import { randomUUID } from "node:crypto";

/**
 * The game-slot state machine (section 5.2).
 *
 * All commands run one at a time through `run()`, so two candidates can never
 * claim the slot at once (FR-S2). The engine keeps the live state in memory,
 * records what changed as persistence "ops", and hands them to a Store that
 * writes them in one database transaction. Time comes from an injected clock,
 * so the whole thing is unit-testable without a database or real timers.
 */

export type SlotKind = "EMPTY" | "RESERVED" | "OCCUPIED";
export type EndReason = "COMPLETED" | "KICKED" | "DISCONNECTED" | "TIMEOUT" | "NO_SHOW" | "SKIPPED";
export type ClosedEntryStatus = "NO_SHOW" | "LEFT" | "DONE" | "SKIPPED" | "REMOVED";

export type Entry = { id: string; candidateId: string; joinedAt: number; sortKey: number };

export type Slot = {
  state: SlotKind;
  candidateId: string | null;
  entryId: string | null;
  sessionId: string | null;
  reservedAt: number | null;
  reservedUntil: number | null;
  sessionStartedAt: number | null;
  sessionEndsAt: number | null;
  lastHeartbeat: number | null;
  disconnectedAt: number | null;
  warned: boolean;
};

export type EngineSettings = {
  reservationMs: number;
  sessionMaxMs: number;
  warnBeforeEndMs: number;
  heartbeatTimeoutMs: number;
  reconnectGraceMs: number;
};

export const DEFAULT_SETTINGS: EngineSettings = {
  reservationMs: 60_000,
  sessionMaxMs: 10 * 60_000,
  warnBeforeEndMs: 60_000,
  heartbeatTimeoutMs: 20_000,
  reconnectGraceMs: 30_000,
};

export type Op =
  | { type: "entry.create"; entry: Entry; status: "WAITING" | "RESERVED"; reservedUntil: number | null }
  | { type: "entry.update"; id: string; status?: "WAITING" | "RESERVED" | ClosedEntryStatus; sortKey?: number; reservedUntil?: number | null; endedAt?: number | null }
  | { type: "session.create"; id: string; candidateId: string; startedAt: number; endedAt?: number; endReason?: EndReason }
  | { type: "session.end"; id: string; endedAt: number; endReason: EndReason }
  | { type: "slot.save"; slot: Slot; intakePaused: boolean };

export type EngineEvent =
  | { type: "changed" }
  | { type: "queued"; candidateId: string; position: number }
  | { type: "reserved"; candidateId: string; expiresAt: number }
  | { type: "live"; candidateId: string; sessionId: string; endsAt: number }
  | { type: "ending-soon"; candidateId: string; secondsLeft: number }
  | { type: "ended"; candidateId: string; sessionId: string | null; reason: EndReason }
  | { type: "left-queue"; candidateId: string; reason: ClosedEntryStatus }
  | { type: "disconnected"; candidateId: string }
  | { type: "reconnected"; candidateId: string };

export interface Store {
  apply(ops: Op[]): Promise<void>;
}

export type Snapshot = { slot: Slot; queue: Entry[]; intakePaused: boolean };

export class SlotError extends Error {
  constructor(public code: "ALREADY_IN" | "NOT_RESERVED" | "NOT_IN" | "NOT_FOUND" | "SLOT_BUSY", message?: string) {
    super(message ?? code);
  }
}

export const emptySlot = (): Slot => ({
  state: "EMPTY",
  candidateId: null,
  entryId: null,
  sessionId: null,
  reservedAt: null,
  reservedUntil: null,
  sessionStartedAt: null,
  sessionEndsAt: null,
  lastHeartbeat: null,
  disconnectedAt: null,
  warned: false,
});

export class SlotEngine {
  private slot: Slot;
  private queue: Entry[];
  private intakePaused: boolean;
  private settings: EngineSettings;
  private ops: Op[] = [];
  private events: EngineEvent[] = [];
  private chain: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(e: EngineEvent) => void>();

  constructor(
    private store: Store,
    private now: () => number = Date.now,
    initial: Snapshot = { slot: emptySlot(), queue: [], intakePaused: false },
    settings: Partial<EngineSettings> = {},
    private newId: () => string = randomUUID,
  ) {
    this.slot = { ...initial.slot };
    this.queue = [...initial.queue].sort((a, b) => a.sortKey - b.sortKey);
    this.intakePaused = initial.intakePaused;
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    // After a server restart, give the active candidate a fresh heartbeat window.
    if (this.slot.state === "OCCUPIED") this.slot.lastHeartbeat = this.now();
  }

  // ---------- read side ----------

  on(fn: (e: EngineEvent) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  snapshot(): Snapshot {
    return { slot: { ...this.slot }, queue: this.queue.map((e) => ({ ...e })), intakePaused: this.intakePaused };
  }

  getSettings(): EngineSettings {
    return { ...this.settings };
  }

  /** 1-based queue position, or null if not waiting. */
  positionOf(candidateId: string): number | null {
    const i = this.queue.findIndex((e) => e.candidateId === candidateId);
    return i < 0 ? null : i + 1;
  }

  statusOf(candidateId: string): { kind: "none" } | { kind: "queued"; position: number; total: number } | { kind: "reserved"; expiresAt: number } | { kind: "live"; sessionId: string; endsAt: number; startedAt: number } {
    if (this.slot.candidateId === candidateId) {
      if (this.slot.state === "RESERVED") return { kind: "reserved", expiresAt: this.slot.reservedUntil! };
      if (this.slot.state === "OCCUPIED")
        return { kind: "live", sessionId: this.slot.sessionId!, endsAt: this.slot.sessionEndsAt!, startedAt: this.slot.sessionStartedAt! };
    }
    const position = this.positionOf(candidateId);
    if (position) return { kind: "queued", position, total: this.queue.length };
    return { kind: "none" };
  }

  // ---------- command plumbing ----------

  /** Serialize every command; persist its ops atomically; then publish events. */
  private run<T>(fn: () => T): Promise<T> {
    const next = this.chain.then(async () => {
      const before = { slot: { ...this.slot }, queue: [...this.queue], intakePaused: this.intakePaused };
      this.ops = [];
      this.events = [];
      let result: T;
      try {
        result = fn();
      } catch (err) {
        this.slot = before.slot;
        this.queue = before.queue;
        this.intakePaused = before.intakePaused;
        throw err;
      }
      const ops = this.ops;
      const events = this.events;
      if (ops.length) {
        try {
          await this.store.apply(ops);
        } catch (err) {
          // Database refused: roll memory back so it never disagrees with storage.
          this.slot = before.slot;
          this.queue = before.queue;
          this.intakePaused = before.intakePaused;
          throw err;
        }
        events.push({ type: "changed" });
      }
      for (const e of events) for (const l of this.listeners) l(e);
      return result;
    });
    this.chain = next.catch(() => {});
    return next;
  }

  private emit(e: EngineEvent) {
    this.events.push(e);
  }

  private saveSlot() {
    this.ops.push({ type: "slot.save", slot: { ...this.slot }, intakePaused: this.intakePaused });
  }

  private holds(candidateId: string) {
    return this.slot.state !== "EMPTY" && this.slot.candidateId === candidateId;
  }

  private nextSortKey() {
    const last = this.queue[this.queue.length - 1];
    return Math.max(this.now(), last ? last.sortKey + 1 : 0);
  }

  /** Put the given entry (already removed from the queue) into the slot as RESERVED. */
  private reserve(entry: Entry, created: boolean) {
    const t = this.now();
    const until = t + this.settings.reservationMs;
    this.slot = { ...emptySlot(), state: "RESERVED", candidateId: entry.candidateId, entryId: entry.id, reservedAt: t, reservedUntil: until };
    if (created) this.ops.push({ type: "entry.create", entry, status: "RESERVED", reservedUntil: until });
    else this.ops.push({ type: "entry.update", id: entry.id, status: "RESERVED", reservedUntil: until });
    this.saveSlot();
    this.emit({ type: "reserved", candidateId: entry.candidateId, expiresAt: until });
  }

  /** If the slot is free, intake is on and someone is waiting: call the next person. */
  private advance(force = false) {
    if (this.slot.state !== "EMPTY") return;
    if (this.intakePaused && !force) return;
    const next = this.queue.shift();
    if (!next) return;
    this.reserve(next, false);
  }

  /** Release the slot. `entryStatus` closes the holder's queue entry. */
  private release(reason: EndReason, entryStatus: ClosedEntryStatus) {
    const s = this.slot;
    if (s.state === "EMPTY") return;
    const t = this.now();
    const candidateId = s.candidateId!;
    if (s.state === "OCCUPIED" && s.sessionId) {
      this.ops.push({ type: "session.end", id: s.sessionId, endedAt: t, endReason: reason });
    } else if (reason === "NO_SHOW") {
      // Record no-shows in history too (FR-A1), as a zero-length session.
      this.ops.push({ type: "session.create", id: this.newId(), candidateId, startedAt: s.reservedAt ?? t, endedAt: t, endReason: "NO_SHOW" });
    }
    this.ops.push({ type: "entry.update", id: s.entryId!, status: entryStatus, endedAt: t, reservedUntil: null });
    this.emit({ type: "ended", candidateId, sessionId: s.sessionId, reason });
    this.slot = emptySlot();
    this.saveSlot();
  }

  private requeue(candidateId: string) {
    const entry: Entry = { id: this.newId(), candidateId, joinedAt: this.now(), sortKey: this.nextSortKey() };
    this.queue.push(entry);
    this.ops.push({ type: "entry.create", entry, status: "WAITING", reservedUntil: null });
    this.emit({ type: "queued", candidateId, position: this.queue.length });
  }

  // ---------- candidate commands ----------

  /** FR-S1: reserve immediately if free and nobody waits, else join the end of the queue. */
  join(candidateId: string) {
    return this.run(() => {
      if (this.holds(candidateId) || this.positionOf(candidateId)) throw new SlotError("ALREADY_IN", "Already in the queue or the slot");
      const entry: Entry = { id: this.newId(), candidateId, joinedAt: this.now(), sortKey: this.nextSortKey() };
      if (this.slot.state === "EMPTY" && this.queue.length === 0 && !this.intakePaused) {
        this.reserve(entry, true);
        return { status: "reserved" as const, expiresAt: this.slot.reservedUntil! };
      }
      this.queue.push(entry);
      this.ops.push({ type: "entry.create", entry, status: "WAITING", reservedUntil: null });
      this.emit({ type: "queued", candidateId, position: this.queue.length });
      return { status: "queued" as const, position: this.queue.length };
    });
  }

  /** FR-S8: leave the queue (or give up the slot) at any time. */
  leave(candidateId: string) {
    return this.run(() => {
      if (this.holds(candidateId)) {
        this.release("COMPLETED", this.slot.state === "OCCUPIED" ? "DONE" : "LEFT");
        this.advance();
        return;
      }
      const i = this.queue.findIndex((e) => e.candidateId === candidateId);
      if (i < 0) throw new SlotError("NOT_IN");
      const [e] = this.queue.splice(i, 1);
      this.ops.push({ type: "entry.update", id: e.id, status: "LEFT", endedAt: this.now() });
      this.emit({ type: "left-queue", candidateId, reason: "LEFT" });
    });
  }

  /** FR-S4: reserved candidate confirms readiness -> OCCUPIED, session starts. */
  ready(candidateId: string) {
    return this.run(() => {
      if (this.slot.state === "OCCUPIED" && this.slot.candidateId === candidateId) {
        return { sessionId: this.slot.sessionId!, endsAt: this.slot.sessionEndsAt! }; // idempotent
      }
      if (this.slot.state !== "RESERVED" || this.slot.candidateId !== candidateId) throw new SlotError("NOT_RESERVED", "You do not hold the reservation");
      const t = this.now();
      const sessionId = this.newId();
      this.slot = {
        ...this.slot,
        state: "OCCUPIED",
        sessionId,
        reservedUntil: null,
        sessionStartedAt: t,
        sessionEndsAt: t + this.settings.sessionMaxMs,
        lastHeartbeat: t,
        disconnectedAt: null,
        warned: false,
      };
      this.ops.push({ type: "session.create", id: sessionId, candidateId, startedAt: t });
      this.ops.push({ type: "entry.update", id: this.slot.entryId!, reservedUntil: null });
      this.saveSlot();
      this.emit({ type: "live", candidateId, sessionId, endsAt: this.slot.sessionEndsAt! });
      return { sessionId, endsAt: this.slot.sessionEndsAt! };
    });
  }

  /** FR-S6: heartbeat from the active candidate's browser (every ~5 s). Not persisted. */
  heartbeat(candidateId: string) {
    if (this.slot.state !== "OCCUPIED" || this.slot.candidateId !== candidateId) return;
    this.slot.lastHeartbeat = this.now();
    if (this.slot.disconnectedAt !== null) {
      this.slot.disconnectedAt = null;
      const e: EngineEvent = { type: "reconnected", candidateId };
      for (const l of this.listeners) {
        l(e);
        l({ type: "changed" });
      }
    }
  }

  // ---------- watchdog ----------

  /** Called every second. Handles reservation timeout, disconnects and session limit. */
  tick() {
    const s = this.slot;
    const t = this.now();
    const st = this.settings;
    const needsWork =
      (s.state === "RESERVED" && s.reservedUntil !== null && t >= s.reservedUntil) ||
      (s.state === "OCCUPIED" &&
        ((s.lastHeartbeat !== null && t - s.lastHeartbeat >= st.heartbeatTimeoutMs) ||
          (s.sessionEndsAt !== null && t >= s.sessionEndsAt - st.warnBeforeEndMs && !s.warned) ||
          (s.sessionEndsAt !== null && t >= s.sessionEndsAt))) ||
      (s.state === "EMPTY" && this.queue.length > 0 && !this.intakePaused);
    if (!needsWork) return Promise.resolve();
    return this.run(() => {
      const s = this.slot;
      const t = this.now();
      if (s.state === "RESERVED" && s.reservedUntil !== null && t >= s.reservedUntil) {
        this.release("NO_SHOW", "NO_SHOW"); // FR-S3
      } else if (s.state === "OCCUPIED") {
        const silentFor = s.lastHeartbeat === null ? 0 : t - s.lastHeartbeat;
        if (silentFor >= st.heartbeatTimeoutMs + st.reconnectGraceMs) {
          this.release("DISCONNECTED", "DONE");
        } else if (s.sessionEndsAt !== null && t >= s.sessionEndsAt) {
          this.release("TIMEOUT", "DONE");
        } else {
          if (silentFor >= st.heartbeatTimeoutMs && s.disconnectedAt === null) {
            s.disconnectedAt = t;
            this.emit({ type: "disconnected", candidateId: s.candidateId! });
            this.emit({ type: "changed" });
          }
          if (s.sessionEndsAt !== null && t >= s.sessionEndsAt - st.warnBeforeEndMs && !s.warned) {
            s.warned = true;
            this.emit({ type: "ending-soon", candidateId: s.candidateId!, secondsLeft: Math.max(0, Math.round((s.sessionEndsAt - t) / 1000)) });
          }
        }
      }
      this.advance();
    });
  }

  // ---------- host commands ----------

  /** Call the next candidate now (also works while intake is paused). */
  startNext() {
    return this.run(() => {
      if (this.slot.state !== "EMPTY") throw new SlotError("SLOT_BUSY", "The slot is not empty");
      if (!this.queue.length) throw new SlotError("NOT_FOUND", "Nobody is waiting");
      this.advance(true);
    });
  }

  endSession() {
    return this.run(() => {
      if (this.slot.state === "EMPTY") throw new SlotError("NOT_FOUND", "No active candidate");
      this.release("COMPLETED", this.slot.state === "OCCUPIED" ? "DONE" : "LEFT");
      this.advance();
    });
  }

  /** Remove the current candidate. They do not go back in the queue. */
  kick() {
    return this.run(() => {
      if (this.slot.state === "EMPTY") throw new SlotError("NOT_FOUND", "No active candidate");
      this.release("KICKED", "REMOVED");
      this.advance();
    });
  }

  /** Pass the current candidate: they go to the back of the queue and the next person is called. */
  skip() {
    return this.run(() => {
      if (this.slot.state === "EMPTY") throw new SlotError("NOT_FOUND", "No active candidate");
      const candidateId = this.slot.candidateId!;
      this.release("SKIPPED", "SKIPPED");
      this.advance();
      this.requeue(candidateId);
    });
  }

  setIntakePaused(paused: boolean) {
    return this.run(() => {
      if (this.intakePaused === paused) return;
      this.intakePaused = paused;
      this.saveSlot();
      this.advance();
    });
  }

  /** FR-S9: give the active candidate more time. */
  extend(ms: number) {
    return this.run(() => {
      if (this.slot.state !== "OCCUPIED" || this.slot.sessionEndsAt === null) throw new SlotError("NOT_FOUND", "No active session");
      this.slot.sessionEndsAt += ms;
      if (this.slot.sessionEndsAt - this.now() > this.settings.warnBeforeEndMs) this.slot.warned = false;
      this.saveSlot();
      return { endsAt: this.slot.sessionEndsAt };
    });
  }

  moveUp(entryId: string) {
    return this.run(() => {
      const i = this.queue.findIndex((e) => e.id === entryId);
      if (i < 0) throw new SlotError("NOT_FOUND");
      if (i === 0) return;
      const a = this.queue[i - 1];
      const b = this.queue[i];
      [a.sortKey, b.sortKey] = [b.sortKey, a.sortKey];
      this.queue[i - 1] = b;
      this.queue[i] = a;
      this.ops.push({ type: "entry.update", id: a.id, sortKey: a.sortKey }, { type: "entry.update", id: b.id, sortKey: b.sortKey });
    });
  }

  /** Queue row "skip": send this waiting person to the back of the line. */
  moveToBack(entryId: string) {
    return this.run(() => {
      const i = this.queue.findIndex((e) => e.id === entryId);
      if (i < 0) throw new SlotError("NOT_FOUND");
      const [e] = this.queue.splice(i, 1);
      e.sortKey = this.nextSortKey();
      this.queue.push(e);
      this.ops.push({ type: "entry.update", id: e.id, sortKey: e.sortKey });
    });
  }

  removeEntry(entryId: string) {
    return this.run(() => {
      const i = this.queue.findIndex((e) => e.id === entryId);
      if (i < 0) throw new SlotError("NOT_FOUND");
      const [e] = this.queue.splice(i, 1);
      this.ops.push({ type: "entry.update", id: e.id, status: "REMOVED", endedAt: this.now() });
      this.emit({ type: "left-queue", candidateId: e.candidateId, reason: "REMOVED" });
    });
  }

  /** Ban / account deletion: take the candidate out of the slot and queue. */
  removeCandidate(candidateId: string) {
    return this.run(() => {
      if (this.holds(candidateId)) {
        this.release("KICKED", "REMOVED");
        this.advance();
      }
      const i = this.queue.findIndex((e) => e.candidateId === candidateId);
      if (i >= 0) {
        const [e] = this.queue.splice(i, 1);
        this.ops.push({ type: "entry.update", id: e.id, status: "REMOVED", endedAt: this.now() });
        this.emit({ type: "left-queue", candidateId, reason: "REMOVED" });
      }
    });
  }

  updateSettings(s: Partial<EngineSettings>) {
    this.settings = { ...this.settings, ...s };
  }
}
