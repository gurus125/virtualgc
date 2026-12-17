import type http from "node:http";
import { Server, type Socket } from "socket.io";
import { z } from "zod";
import { prisma } from "./db";
import { log } from "./log";
import { config } from "./config";
import { readCandidate, readHost } from "./auth/session";
import type { SlotService } from "./slot/service";

type Who = { role: "host" } | { role: "candidate"; candidateId: string } | { role: "obs" };

const room = { host: "host", candidates: "candidates", obs: "obs", cand: (id: string) => `c:${id}` };

/**
 * Socket.IO realtime layer (section 7).
 * server -> client: slot:update, queue:update, you:status, you:reserved, you:live,
 *   session:ending-soon, session:ended, host:message, host:notify
 * client -> server: heartbeat, host:send-message
 */
export function attachRealtime(server: http.Server, service: SlotService) {
  const io = new Server(server, { serveClient: false, cors: config.dev ? undefined : { origin: config.appBaseUrl } });
  let banner: { candidateId: string; text: string } | null = null;

  io.use(async (socket, next) => {
    const kind = socket.handshake.auth?.as;
    try {
      if (kind === "host") {
        const h = await readHost(socket.request);
        if (!h) return next(new Error("unauthorized"));
        socket.data.who = { role: "host" } satisfies Who;
      } else if (kind === "obs") {
        const token = String(socket.handshake.auth?.token ?? "");
        const host = token.length >= 32 ? await prisma.host.findFirst({ where: { obsToken: token }, select: { id: true } }) : null;
        if (!host) return next(new Error("unauthorized"));
        socket.data.who = { role: "obs" } satisfies Who;
      } else {
        const c = await readCandidate(socket.request);
        if (!c) return next(new Error("unauthorized"));
        const row = await prisma.candidate.findUnique({ where: { id: c.candidateId }, select: { status: true } });
        if (!row || row.status === "BANNED") return next(new Error("forbidden"));
        socket.data.who = { role: "candidate", candidateId: c.candidateId } satisfies Who;
      }
      next();
    } catch (err) {
      next(err as Error);
    }
  });

  const publicSlot = async () => {
    const v = await service.view();
    return {
      state: v.slot.state,
      currentCandidate: v.slot.currentCandidate ? { displayId: v.slot.currentCandidate.displayId } : null,
      sessionStartedAt: v.slot.sessionStartedAt,
      intakePaused: v.slot.intakePaused,
      queueLength: v.queue.length,
    };
  };

  const personal = (candidateId: string) => service.engine.statusOf(candidateId);

  const sendCandidateState = async (socket: Socket | null, candidateId?: string) => {
    const slot = await publicSlot();
    if (socket && candidateId) {
      socket.emit("slot:update", slot);
      socket.emit("you:status", { ...personal(candidateId), serverNow: Date.now() });
      const p = service.engine.positionOf(candidateId);
      socket.emit("queue:update", { entries: p ? [{ position: p, total: slot.queueLength }] : [] });
      if (banner?.candidateId === candidateId) socket.emit("host:message", { text: banner.text });
    }
    return slot;
  };

  // Coalesce bursts of changes into one broadcast.
  let pending: NodeJS.Timeout | null = null;
  const broadcast = () => {
    if (pending) return;
    pending = setTimeout(async () => {
      pending = null;
      try {
        const view = await service.view();
        io.to(room.host).emit("slot:update", { ...view.slot, serverNow: Date.now() });
        io.to(room.host).emit("queue:update", { entries: view.queue });
        const slot = await publicSlot();
        io.to(room.candidates).emit("slot:update", slot);
        io.to(room.obs).emit("slot:update", { state: slot.state, live: view.slot.state === "OCCUPIED" });
        // Each candidate gets only their own position (FR-S7).
        const sockets = await io.in(room.candidates).fetchSockets();
        for (const s of sockets) {
          const who = s.data.who as Who;
          if (who.role !== "candidate") continue;
          s.emit("you:status", { ...personal(who.candidateId), serverNow: Date.now() });
          const p = service.engine.positionOf(who.candidateId);
          s.emit("queue:update", { entries: p ? [{ position: p, total: slot.queueLength }] : [] });
        }
      } catch (err) {
        log.error("realtime.broadcast_failed", { err: String(err) });
      }
    }, 30);
  };

  service.engine.on(async (e) => {
    switch (e.type) {
      case "changed":
        return broadcast();
      case "reserved":
        return io.to(room.cand(e.candidateId)).emit("you:reserved", { expiresAt: e.expiresAt });
      case "live":
        return io.to(room.cand(e.candidateId)).emit("you:live", { livekitRoom: config.livekit.room, endsAt: e.endsAt });
      case "ending-soon":
        return io.to(room.cand(e.candidateId)).emit("session:ending-soon", { secondsLeft: e.secondsLeft });
      case "ended":
        if (banner?.candidateId === e.candidateId) banner = null;
        io.to(room.cand(e.candidateId)).emit("session:ended", { reason: e.reason });
        return io.to(room.host).emit("host:notify", { kind: "ended", reason: e.reason, candidate: (await service.info([e.candidateId])).get(e.candidateId) });
      case "left-queue":
        return io.to(room.cand(e.candidateId)).emit("queue:left", { reason: e.reason });
      case "queued": {
        const info = (await service.info([e.candidateId])).get(e.candidateId);
        return io.to(room.host).emit("host:notify", { kind: "joined", candidate: info, position: e.position }); // FR-H3
      }
      case "disconnected":
      case "reconnected":
        return io.to(room.host).emit("host:notify", { kind: e.type, candidate: (await service.info([e.candidateId])).get(e.candidateId) });
    }
  });

  const messageSchema = z.object({ text: z.string().trim().max(120) });

  io.on("connection", async (socket) => {
    const who = socket.data.who as Who;
    if (who.role === "host") {
      socket.join(room.host);
      const view = await service.view();
      socket.emit("slot:update", { ...view.slot, serverNow: Date.now() });
      socket.emit("queue:update", { entries: view.queue });
      socket.on("host:send-message", (raw, ack?: (r: unknown) => void) => {
        const parsed = messageSchema.safeParse(raw);
        const holder = service.engine.snapshot().slot;
        if (!parsed.success || holder.state !== "OCCUPIED" || !holder.candidateId) return ack?.({ ok: false });
        const text = parsed.data.text;
        banner = text ? { candidateId: holder.candidateId, text } : null;
        io.to(room.cand(holder.candidateId)).emit("host:message", { text });
        ack?.({ ok: true });
      });
    } else if (who.role === "obs") {
      socket.join(room.obs);
      const slot = await publicSlot();
      socket.emit("slot:update", { state: slot.state, live: slot.state === "OCCUPIED" });
    } else {
      socket.join([room.candidates, room.cand(who.candidateId)]);
      await sendCandidateState(socket, who.candidateId);
      socket.on("heartbeat", () => service.engine.heartbeat(who.candidateId));
    }
  });

  return {
    io,
    /** Disconnect all sockets of a candidate (ban / deletion). */
    async kickCandidate(candidateId: string, reason: string) {
      io.to(room.cand(candidateId)).emit("account:blocked", { reason });
      io.in(room.cand(candidateId)).disconnectSockets(true);
    },
  };
}
