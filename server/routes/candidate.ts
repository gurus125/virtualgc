import express from "express";
import { z } from "zod";
import { prisma } from "../db";
import { ah, HttpError, parse } from "../http";
import { requireCandidate } from "../auth/session";
import { mintToken } from "../livekit";
import type { SlotService } from "../slot/service";

/** Load the logged-in candidate and make sure they may take part. */
async function activeCandidate(candidateId: string) {
  const c = await prisma.candidate.findUnique({ where: { id: candidateId } });
  if (!c) throw new HttpError(401, "Account not found");
  if (c.status === "BANNED") throw new HttpError(403, "Your account is blocked. Please contact the game staff.", "BANNED");
  return c;
}

export function candidateRoutes(service: SlotService) {
  const r = express.Router();
  r.use(requireCandidate);

  r.get(
    "/me",
    ah(async (req, res) => {
      const c = await prisma.candidate.findUnique({ where: { id: req.candidate!.candidateId } });
      if (!c) throw new HttpError(401, "Account not found");
      const settings = await prisma.settings.findUnique({ where: { id: 1 } });
      res.json({
        candidate: { id: c.id, displayId: c.displayId, name: c.name, email: c.email, phone: c.phone, status: c.status, consentAt: c.consentAt },
        slot: service.engine.statusOf(c.id),
        settings: { requirePortrait: settings?.requirePortrait ?? false, reservationSeconds: settings?.reservationSeconds ?? 60 },
      });
    }),
  );

  r.post(
    "/queue/join",
    ah(async (req, res) => {
      const c = await activeCandidate(req.candidate!.candidateId);
      if (c.status === "PENDING_APPROVAL") throw new HttpError(403, "Waiting for staff approval", "PENDING_APPROVAL");
      if (!c.consentAt) throw new HttpError(403, "Please accept the consent notice first", "CONSENT_REQUIRED");
      await service.info([c.id]);
      res.json(await service.engine.join(c.id));
    }),
  );

  r.post(
    "/queue/leave",
    ah(async (req, res) => {
      await service.engine.leave(req.candidate!.candidateId);
      res.json({ ok: true });
    }),
  );

  r.post(
    "/slot/ready",
    ah(async (req, res) => {
      await activeCandidate(req.candidate!.candidateId);
      res.json(await service.engine.ready(req.candidate!.candidateId));
    }),
  );

  /** LiveKit token. Publishing is only granted to the candidate whose session is live. */
  r.post(
    "/livekit/token",
    ah(async (req, res) => {
      const { mode } = parse(z.object({ mode: z.enum(["player", "spectator"]) }), req.body);
      const c = await activeCandidate(req.candidate!.candidateId);
      if (mode === "player") {
        const st = service.engine.statusOf(c.id);
        if (st.kind !== "live") throw new HttpError(403, "It is not your turn", "NOT_ACTIVE");
        return res.json(await mintToken("candidate", { candidateId: c.id, name: `${c.displayId} ${c.name}` }));
      }
      if (c.status !== "ACTIVE") throw new HttpError(403, "Not approved yet", "PENDING_APPROVAL");
      res.json(await mintToken("spectator", { candidateId: c.id, name: c.displayId }));
    }),
  );

  return r;
}
