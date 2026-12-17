import { prisma } from "../db";
import { config } from "../config";
import { log } from "../log";
import { Identity, removeParticipant } from "../livekit";
import { SlotEngine, type EngineEvent } from "./engine";
import { PrismaStore, loadSnapshot } from "./prismaStore";

export type CandidateInfo = { id: string; displayId: string; name: string };

/**
 * Owns the single SlotEngine for this process, its 1-second watchdog,
 * candidate name lookups for broadcasting, and LiveKit side effects.
 *
 * Run exactly ONE app instance: the engine is the single writer of slot state.
 */
export class SlotService {
  engine!: SlotEngine;
  private names = new Map<string, CandidateInfo>();
  private timer?: NodeJS.Timeout;

  async start() {
    const settings = await prisma.settings.findUnique({ where: { id: 1 } });
    const snapshot = await loadSnapshot();
    this.engine = new SlotEngine(new PrismaStore(), Date.now, snapshot, {
      reservationMs: (settings?.reservationSeconds ?? 60) * 1000,
      sessionMaxMs: (settings?.sessionMaxMinutes ?? 10) * 60_000,
      // Overridable for automated tests only; defaults are the spec's 20 s + 30 s.
      heartbeatTimeoutMs: (config.dev && Number(process.env.SLOT_HEARTBEAT_TIMEOUT_MS)) || 20_000,
      reconnectGraceMs: (config.dev && Number(process.env.SLOT_RECONNECT_GRACE_MS)) || 30_000,
    });
    await this.info([...snapshot.queue.map((e) => e.candidateId), snapshot.slot.candidateId].filter(Boolean) as string[]);
    this.engine.on((e) => this.onEvent(e));
    this.timer = setInterval(() => {
      this.engine.tick().catch((err) => log.error("slot.tick_failed", { err: String(err) }));
    }, 1000);
    log.info("slot.service_started", { state: snapshot.slot.state, queued: snapshot.queue.length });
  }

  stop() {
    clearInterval(this.timer);
  }

  private onEvent(e: EngineEvent) {
    if (e.type === "changed") return;
    const name = "candidateId" in e ? this.names.get(e.candidateId)?.displayId : undefined;
    log.info(`slot.${e.type}`, { ...e, displayId: name });
    if (e.type === "ended") {
      // Server-side enforcement: the candidate's media connection is cut when their turn ends.
      void removeParticipant(Identity.candidate(e.candidateId));
    }
  }

  /** Cached candidate names for queue/slot broadcasts. */
  async info(ids: string[]): Promise<Map<string, CandidateInfo>> {
    const missing = ids.filter((id) => !this.names.has(id));
    if (missing.length) {
      const rows = await prisma.candidate.findMany({ where: { id: { in: missing } }, select: { id: true, displayId: true, name: true } });
      for (const r of rows) this.names.set(r.id, r);
    }
    return this.names;
  }

  forget(candidateId: string) {
    this.names.delete(candidateId);
  }

  /** Full public view of slot + queue (host dashboard). */
  async view() {
    const snap = this.engine.snapshot();
    const ids = [...snap.queue.map((e) => e.candidateId), ...(snap.slot.candidateId ? [snap.slot.candidateId] : [])];
    const names = await this.info(ids);
    const s = snap.slot;
    return {
      slot: {
        state: s.state,
        currentCandidate: s.candidateId ? names.get(s.candidateId) ?? { id: s.candidateId, displayId: "?", name: "Unknown" } : null,
        reservedUntil: s.reservedUntil,
        sessionStartedAt: s.sessionStartedAt,
        sessionEndsAt: s.sessionEndsAt,
        disconnected: s.disconnectedAt !== null,
        intakePaused: snap.intakePaused,
      },
      queue: snap.queue.map((e, i) => ({
        entryId: e.id,
        position: i + 1,
        joinedAt: e.joinedAt,
        candidate: names.get(e.candidateId) ?? { id: e.candidateId, displayId: "?", name: "Unknown" },
      })),
    };
  }
}

export const slotService = new SlotService();
