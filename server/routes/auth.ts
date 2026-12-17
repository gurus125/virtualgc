import express from "express";
import { createHash, randomBytes } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { config, skipRateLimits } from "../config";
import { ah, HttpError, parse } from "../http";
import { clearCookies, requireCandidate, setCandidateCookie, setHostCookie } from "../auth/session";
import { safeEqual, verifyPassword } from "../auth/password";
import { mailer } from "../auth/email";
import { mintToken } from "../livekit";
import { log } from "../log";
import type { SlotService } from "../slot/service";

const LINK_TTL_MS = 15 * 60_000;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const limiter = (limit: number, windowMinutes: number) =>
  rateLimit({ skip: () => skipRateLimits, windowMs: windowMinutes * 60_000, limit, standardHeaders: "draft-8", legacyHeaders: false, message: { error: "Too many attempts. Please wait a few minutes." } });

async function sendLink(candidate: { id: string; name: string; email: string | null }) {
  if (!candidate.email) return;
  const token = randomBytes(32).toString("base64url");
  await prisma.magicLink.create({ data: { tokenHash: sha256(token), candidateId: candidate.id, expiresAt: new Date(Date.now() + LINK_TTL_MS) } });
  await mailer.sendMagicLink(candidate.email, candidate.name, `${config.appBaseUrl}/login/verify?token=${token}`);
}

const registerBody = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(200),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[+0-9 ()-]*$/, "digits only")
    .optional()
    .transform((v) => (v ? v.replace(/[^+0-9]/g, "") : undefined)),
  code: z.string().trim().min(1, "Registration code is required").max(64),
});

export function authRoutes(service: SlotService, hooks: { onCandidateBlocked: (id: string, reason: string) => void }) {
  const r = express.Router();

  // FR-C1 + staff registration code. Login is by emailed magic link (FR-C2).
  r.post(
    "/candidates/register",
    limiter(10, 15),
    ah(async (req, res) => {
      const body = parse(registerBody, req.body);
      const settings = await prisma.settings.findUniqueOrThrow({ where: { id: 1 } });
      if (!settings.registrationCode) throw new HttpError(403, "Registration is closed right now", "REGISTRATION_CLOSED");
      if (!safeEqual(body.code.toUpperCase(), settings.registrationCode.toUpperCase())) throw new HttpError(403, "Wrong registration code. Ask the game staff.", "BAD_CODE");
      let candidate;
      try {
        candidate = await prisma.$transaction(async (tx) => {
          const c = await tx.candidate.create({
            data: { name: body.name, email: body.email, phone: body.phone || null, displayId: `tmp-${randomBytes(8).toString("hex")}`, status: settings.requireApproval ? "PENDING_APPROVAL" : "ACTIVE" },
          });
          return tx.candidate.update({ where: { id: c.id }, data: { displayId: `C-${c.seq}` } });
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          const field = String((err.meta?.target as string[] | undefined)?.join(",") ?? "");
          throw new HttpError(409, field.includes("phone") ? "This phone number is already registered" : "This email is already registered. Use Log in instead.", "DUPLICATE");
        }
        throw err;
      }
      log.info("candidate.registered", { displayId: candidate.displayId, pending: candidate.status === "PENDING_APPROVAL" });
      await sendLink(candidate);
      res.json({ ok: true, displayId: candidate.displayId });
    }),
  );

  r.post(
    "/auth/request-link",
    limiter(5, 15),
    ah(async (req, res) => {
      const { email } = parse(z.object({ email: z.string().trim().toLowerCase().email() }), req.body);
      const c = await prisma.candidate.findUnique({ where: { email } });
      if (c && c.status !== "BANNED") await sendLink(c);
      res.json({ ok: true }); // same answer either way: does not reveal who is registered
    }),
  );

  r.post(
    "/auth/verify",
    limiter(20, 15),
    ah(async (req, res) => {
      const { token } = parse(z.object({ token: z.string().min(20).max(200) }), req.body);
      const link = await prisma.magicLink.findUnique({ where: { tokenHash: sha256(token) }, include: { candidate: true } });
      if (!link || link.usedAt || link.expiresAt < new Date()) throw new HttpError(400, "This link has expired or was already used. Request a new one.", "LINK_INVALID");
      const used = await prisma.magicLink.updateMany({ where: { id: link.id, usedAt: null }, data: { usedAt: new Date() } });
      if (used.count !== 1) throw new HttpError(400, "This link was already used.", "LINK_INVALID");
      if (link.candidate.status === "BANNED") throw new HttpError(403, "Your account is blocked.", "BANNED");
      await setCandidateCookie(res, link.candidateId);
      res.json({ ok: true });
    }),
  );

  r.post("/auth/logout", (_req, res) => {
    clearCookies(res, "candidate");
    res.json({ ok: true });
  });

  r.post(
    "/auth/host-login",
    limiter(10, 15),
    ah(async (req, res) => {
      const { email, password } = parse(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) }), req.body);
      const h = await prisma.host.findUnique({ where: { email } });
      if (!h || !(await verifyPassword(password, h.passwordHash))) throw new HttpError(401, "Wrong email or password");
      await setHostCookie(res, h.id);
      log.info("host.login", { email });
      res.json({ ok: true });
    }),
  );

  r.post("/auth/host-logout", (_req, res) => {
    clearCookies(res, "host");
    res.json({ ok: true });
  });

  // Consent before first session (section 11)
  r.post(
    "/consent",
    requireCandidate,
    ah(async (req, res) => {
      await prisma.candidate.update({ where: { id: req.candidate!.candidateId }, data: { consentAt: new Date() } });
      res.json({ ok: true });
    }),
  );

  // Candidate deletes their own account and data (section 11)
  r.post(
    "/me/delete",
    requireCandidate,
    ah(async (req, res) => {
      const id = req.candidate!.candidateId;
      await service.engine.removeCandidate(id);
      hooks.onCandidateBlocked(id, "deleted");
      await prisma.candidate.delete({ where: { id } });
      service.forget(id);
      clearCookies(res, "candidate");
      log.info("candidate.self_deleted", { candidateId: id });
      res.json({ ok: true });
    }),
  );

  // OBS feed: authenticated by the long secret in its URL (FR-O4)
  r.post(
    "/obs/token",
    limiter(30, 1),
    ah(async (req, res) => {
      const { token } = parse(z.object({ token: z.string().max(200) }), req.body);
      const host = token.length >= 32 ? await prisma.host.findUnique({ where: { obsToken: token } }) : null;
      if (!host) throw new HttpError(401, "Invalid OBS token");
      const settings = await prisma.settings.findUnique({ where: { id: 1 } });
      res.json({ ...(await mintToken("obs")), placeholderImageUrl: settings?.placeholderImageUrl ?? null });
    }),
  );

  return r;
}
