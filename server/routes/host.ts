import express from "express";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { EndReason, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { ah, HttpError, parse } from "../http";
import { requireHost } from "../auth/session";
import { Identity, mintToken, removeParticipant } from "../livekit";
import { log } from "../log";
import type { SlotService } from "../slot/service";

export const newObsToken = () => randomBytes(24).toString("base64url"); // 32 chars

const entryBody = z.object({ entryId: z.string().uuid() });
const candidateBody = z.object({ candidateId: z.string().uuid() });

const settingsBody = z.object({
  sessionMaxMinutes: z.number().int().min(1).max(180),
  reservationSeconds: z.number().int().min(10).max(600),
  requireApproval: z.boolean(),
  placeholderImageUrl: z.string().trim().max(500).url().or(z.literal("")).nullable(),
  defaultResolution: z.enum(["480p", "720p", "1080p"]),
  defaultFps: z.union([z.literal(15), z.literal(24), z.literal(30)]),
  registrationCode: z.string().trim().max(64),
  requirePortrait: z.boolean(),
});

export function hostRoutes(service: SlotService, hooks: { onCandidateBlocked: (id: string, reason: string) => void }) {
  const r = express.Router();
  r.use(requireHost);
  const e = () => service.engine;

  r.get(
    "/me",
    ah(async (req, res) => {
      const h = await prisma.host.findUnique({ where: { id: req.hostAuth!.hostId }, select: { email: true, obsToken: true } });
      if (!h) throw new HttpError(401, "Host not found");
      res.json({ email: h.email, obsToken: h.obsToken, state: await service.view() });
    }),
  );

  r.post("/livekit-token", ah(async (_req, res) => res.json(await mintToken("host", { name: "Host" }))));

  // ----- slot controls (FR-S5, FR-S9, FR-S10) -----
  r.post("/start-next", ah(async (_req, res) => res.json((await e().startNext()) ?? { ok: true })));
  r.post("/end-session", ah(async (_req, res) => res.json((await e().endSession()) ?? { ok: true })));
  r.post("/kick", ah(async (_req, res) => res.json((await e().kick()) ?? { ok: true })));
  r.post("/skip", ah(async (_req, res) => res.json((await e().skip()) ?? { ok: true })));
  r.post(
    "/pause-intake",
    ah(async (req, res) => {
      const { paused } = parse(z.object({ paused: z.boolean() }), req.body);
      await e().setIntakePaused(paused);
      res.json({ ok: true, paused });
    }),
  );
  r.post(
    "/extend",
    ah(async (req, res) => {
      const { minutes } = parse(z.object({ minutes: z.number().min(0.5).max(60).default(2) }), req.body ?? {});
      res.json(await e().extend(minutes * 60_000));
    }),
  );

  // ----- queue row actions -----
  r.post("/queue/move-up", ah(async (req, res) => (await e().moveUp(parse(entryBody, req.body).entryId), res.json({ ok: true }))));
  r.post("/queue/move-to-back", ah(async (req, res) => (await e().moveToBack(parse(entryBody, req.body).entryId), res.json({ ok: true }))));
  r.post("/queue/remove", ah(async (req, res) => (await e().removeEntry(parse(entryBody, req.body).entryId), res.json({ ok: true }))));

  // ----- candidates: ban / unban / approve (FR-A4, FR-C5) -----
  r.get(
    "/candidates",
    ah(async (req, res) => {
      const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
      const where: Prisma.CandidateWhereInput = q
        ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { displayId: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }] }
        : {};
      const rows = await prisma.candidate.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 200,
        select: { id: true, displayId: true, name: true, email: true, phone: true, status: true, createdAt: true, _count: { select: { sessions: true } } },
      });
      res.json({ candidates: rows });
    }),
  );
  r.post(
    "/ban",
    ah(async (req, res) => {
      const { candidateId } = parse(candidateBody, req.body);
      await prisma.candidate.update({ where: { id: candidateId }, data: { status: "BANNED" } });
      await e().removeCandidate(candidateId);
      hooks.onCandidateBlocked(candidateId, "banned");
      log.info("candidate.banned", { candidateId });
      res.json({ ok: true });
    }),
  );
  r.post(
    "/unban",
    ah(async (req, res) => {
      const { candidateId } = parse(candidateBody, req.body);
      await prisma.candidate.update({ where: { id: candidateId }, data: { status: "ACTIVE" } });
      res.json({ ok: true });
    }),
  );
  r.post(
    "/approve",
    ah(async (req, res) => {
      const { candidateId } = parse(candidateBody, req.body);
      await prisma.candidate.update({ where: { id: candidateId, status: "PENDING_APPROVAL" }, data: { status: "ACTIVE" } });
      res.json({ ok: true });
    }),
  );
  r.post(
    "/delete-candidate",
    ah(async (req, res) => {
      const { candidateId } = parse(candidateBody, req.body);
      await e().removeCandidate(candidateId);
      hooks.onCandidateBlocked(candidateId, "deleted");
      await prisma.candidate.delete({ where: { id: candidateId } });
      service.forget(candidateId);
      res.json({ ok: true });
    }),
  );

  // ----- history (FR-A1..A3, FR-H4) -----
  const historyWhere = (q: Record<string, unknown>): Prisma.SessionWhereInput => {
    const where: Prisma.SessionWhereInput = {};
    if (typeof q.candidateId === "string" && q.candidateId) where.candidateId = q.candidateId;
    if (typeof q.reason === "string" && q.reason) where.endReason = q.reason as EndReason;
    if (typeof q.q === "string" && q.q.trim()) {
      const s = q.q.trim();
      where.candidate = { OR: [{ name: { contains: s, mode: "insensitive" } }, { displayId: { contains: s, mode: "insensitive" } }, { email: { contains: s, mode: "insensitive" } }] };
    }
    return where;
  };
  const sessionRow = (s: Prisma.SessionGetPayload<{ include: { candidate: { select: { displayId: true; name: true; email: true; phone: true } } } }>) => ({
    id: s.id,
    candidateId: s.candidateId,
    displayId: s.candidate.displayId,
    name: s.candidate.name,
    email: s.candidate.email,
    phone: s.candidate.phone,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    durationSeconds: s.endedAt ? Math.round((s.endedAt.getTime() - s.startedAt.getTime()) / 1000) : null,
    endReason: s.endReason,
    hostNote: s.hostNote,
    score: s.score,
  });
  const include = { candidate: { select: { displayId: true, name: true, email: true, phone: true } } } as const;

  r.get(
    "/history",
    ah(async (req, res) => {
      const page = Math.max(1, Number(req.query.page) || 1);
      const take = 50;
      const where = historyWhere(req.query);
      const [total, rows] = await Promise.all([
        prisma.session.count({ where }),
        prisma.session.findMany({ where, include, orderBy: { startedAt: "desc" }, skip: (page - 1) * take, take }),
      ]);
      res.json({ total, page, pageSize: take, sessions: rows.map(sessionRow) });
    }),
  );

  r.get(
    "/history.csv",
    ah(async (req, res) => {
      const rows = await prisma.session.findMany({ where: historyWhere(req.query), include, orderBy: { startedAt: "desc" } });
      const esc = (v: unknown) => {
        let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // prevent spreadsheet formula injection
        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const header = ["session_id", "display_id", "name", "email", "phone", "started_at", "ended_at", "duration_seconds", "end_reason", "score", "host_note"];
      const lines = rows.map(sessionRow).map((s) =>
        [s.id, s.displayId, s.name, s.email, s.phone, s.startedAt, s.endedAt, s.durationSeconds, s.endReason, s.score, s.hostNote].map(esc).join(","),
      );
      res.setHeader("content-type", "text/csv; charset=utf-8");
      res.setHeader("content-disposition", `attachment; filename="session-history-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.send("\uFEFF" + [header.join(","), ...lines].join("\r\n"));
    }),
  );

  r.post(
    "/history/:id",
    ah(async (req, res) => {
      const id = parse(z.string().uuid(), req.params.id);
      const body = parse(z.object({ hostNote: z.string().max(2000).nullable().optional(), score: z.number().int().min(-1_000_000).max(1_000_000).nullable().optional() }), req.body);
      const s = await prisma.session.update({ where: { id }, data: body, include });
      res.json(sessionRow(s));
    }),
  );

  // ----- settings -----
  r.get(
    "/settings",
    ah(async (_req, res) => {
      res.json(await prisma.settings.findUniqueOrThrow({ where: { id: 1 } }));
    }),
  );
  r.post(
    "/settings",
    ah(async (req, res) => {
      const body = parse(settingsBody, req.body);
      const saved = await prisma.settings.update({ where: { id: 1 }, data: { ...body, placeholderImageUrl: body.placeholderImageUrl || null } });
      e().updateSettings({ reservationMs: saved.reservationSeconds * 1000, sessionMaxMs: saved.sessionMaxMinutes * 60_000 });
      log.info("settings.updated", { ...body, registrationCode: body.registrationCode ? "(set)" : "" });
      res.json(saved);
    }),
  );
  r.post(
    "/regenerate-obs-token",
    ah(async (req, res) => {
      const h = await prisma.host.update({ where: { id: req.hostAuth!.hostId }, data: { obsToken: newObsToken() } });
      await removeParticipant(Identity.obs); // the old URL's live connection is cut too
      res.json({ obsToken: h.obsToken });
    }),
  );

  return r;
}
