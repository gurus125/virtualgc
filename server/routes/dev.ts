import express from "express";
import { randomBytes } from "node:crypto";
import { prisma } from "../db";
import { ah } from "../http";
import { setCandidateCookie, setHostCookie } from "../auth/session";
import { devLastLinks } from "../auth/email";

/**
 * Test-only shortcuts used by the automated end-to-end tests.
 * Mounted ONLY when NODE_ENV != production AND ENABLE_DEV_LOGIN=1.
 */
export function devRoutes() {
  const r = express.Router();
  r.post(
    "/login-candidate",
    ah(async (req, res) => {
      const name = String(req.body?.name ?? "Test Candidate").slice(0, 80);
      const c = await prisma.$transaction(async (tx) => {
        const created = await tx.candidate.create({
          data: { name, email: `${randomBytes(6).toString("hex")}@test.local`, displayId: `tmp-${randomBytes(8).toString("hex")}`, consentAt: new Date() },
        });
        return tx.candidate.update({ where: { id: created.id }, data: { displayId: `C-${created.seq}` } });
      });
      await setCandidateCookie(res, c.id);
      res.json({ id: c.id, displayId: c.displayId });
    }),
  );
  r.post(
    "/login-host",
    ah(async (_req, res) => {
      const h = await prisma.host.findFirstOrThrow();
      await setHostCookie(res, h.id);
      res.json({ ok: true });
    }),
  );
  r.get("/last-link", (req, res) => {
    res.json({ link: devLastLinks.get(String(req.query.email ?? "").toLowerCase()) ?? null });
  });
  return r;
}
