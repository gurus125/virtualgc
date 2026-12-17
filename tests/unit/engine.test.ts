import { describe, it, expect, beforeEach } from "vitest";
import { SlotEngine, SlotError, type EngineEvent, type Op, type Store } from "../../server/slot/engine";

class MemStore implements Store {
  ops: Op[] = [];
  failNext = false;
  async apply(ops: Op[]) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("db down");
    }
    this.ops.push(...ops);
  }
}

let t = 1_000_000;
const clock = () => t;
let ids = 0;
const newId = () => `id-${++ids}`;

function setup(settings = {}) {
  const store = new MemStore();
  const engine = new SlotEngine(store, clock, undefined, settings, newId);
  const events: EngineEvent[] = [];
  engine.on((e) => events.push(e));
  return { store, engine, events };
}

beforeEach(() => {
  t = 1_000_000;
  ids = 0;
});

describe("join (FR-S1, FR-S2, FR-C4)", () => {
  it("reserves immediately when the slot is empty and nobody waits", async () => {
    const { engine } = setup();
    expect(await engine.join("a")).toEqual({ status: "reserved", expiresAt: t + 60_000 });
    expect(engine.snapshot().slot.state).toBe("RESERVED");
  });

  it("queues everyone else in order with positions", async () => {
    const { engine } = setup();
    await engine.join("a");
    expect(await engine.join("b")).toEqual({ status: "queued", position: 1 });
    expect(await engine.join("c")).toEqual({ status: "queued", position: 2 });
    expect(engine.statusOf("c")).toEqual({ kind: "queued", position: 2, total: 2 });
  });

  it("two simultaneous joins: exactly one gets the slot", async () => {
    const { engine } = setup();
    const results = await Promise.all([engine.join("a"), engine.join("b")]);
    expect(results.filter((r) => r.status === "reserved")).toHaveLength(1);
    expect(results.filter((r) => r.status === "queued")).toHaveLength(1);
  });

  it("100 simultaneous joins: one slot holder, 99 queued, no duplicates", async () => {
    const { engine } = setup();
    const ids = Array.from({ length: 100 }, (_, i) => `c${i}`);
    const results = await Promise.all(ids.map((id) => engine.join(id)));
    expect(results.filter((r) => r.status === "reserved")).toHaveLength(1);
    const snap = engine.snapshot();
    expect(snap.queue).toHaveLength(99);
    expect(new Set(snap.queue.map((e) => e.candidateId)).size).toBe(99);
  });

  it("rejects duplicate joins", async () => {
    const { engine } = setup();
    await engine.join("a");
    await engine.join("b");
    await expect(engine.join("a")).rejects.toThrow(SlotError);
    await expect(engine.join("b")).rejects.toThrow(SlotError);
    await expect(Promise.all([engine.join("x"), engine.join("x")])).rejects.toThrow(SlotError);
    expect(engine.snapshot().queue.filter((e) => e.candidateId === "x")).toHaveLength(1);
  });

  it("queues instead of reserving while intake is paused", async () => {
    const { engine } = setup();
    await engine.setIntakePaused(true);
    expect((await engine.join("a")).status).toBe("queued");
    expect(engine.snapshot().slot.state).toBe("EMPTY");
    await engine.setIntakePaused(false);
    expect(engine.snapshot().slot).toMatchObject({ state: "RESERVED", candidateId: "a" });
  });
});

describe("reservation and session (FR-S3, FR-S4, FR-S5)", () => {
  it("ready moves RESERVED -> OCCUPIED and starts a session", async () => {
    const { engine, store, events } = setup();
    await engine.join("a");
    const r = await engine.ready("a");
    expect(engine.snapshot().slot).toMatchObject({ state: "OCCUPIED", candidateId: "a", sessionId: r.sessionId });
    expect(store.ops.some((o) => o.type === "session.create" && o.candidateId === "a")).toBe(true);
    expect(events.some((e) => e.type === "live" && e.candidateId === "a")).toBe(true);
  });

  it("only the reserved candidate can confirm", async () => {
    const { engine } = setup();
    await engine.join("a");
    await engine.join("b");
    await expect(engine.ready("b")).rejects.toMatchObject({ code: "NOT_RESERVED" });
  });

  it("no-show after the timeout: skipped, recorded, next called", async () => {
    const { engine, store, events } = setup();
    await engine.join("a");
    await engine.join("b");
    t += 59_000;
    await engine.tick();
    expect(engine.snapshot().slot.candidateId).toBe("a");
    t += 1_000;
    await engine.tick();
    expect(engine.snapshot().slot).toMatchObject({ state: "RESERVED", candidateId: "b" });
    expect(events).toContainEqual(expect.objectContaining({ type: "ended", candidateId: "a", reason: "NO_SHOW" }));
    expect(store.ops).toContainEqual(expect.objectContaining({ type: "session.create", candidateId: "a", endReason: "NO_SHOW" }));
    await expect(engine.ready("a")).rejects.toThrow();
  });

  it("reservation timeout is configurable", async () => {
    const { engine } = setup({ reservationMs: 5_000 });
    await engine.join("a");
    t += 5_000;
    await engine.tick();
    expect(engine.snapshot().slot.state).toBe("EMPTY");
  });

  it("end session frees the slot and reserves the next automatically", async () => {
    const { engine, store } = setup();
    await engine.join("a");
    await engine.join("b");
    await engine.ready("a");
    await engine.endSession();
    expect(engine.snapshot().slot).toMatchObject({ state: "RESERVED", candidateId: "b" });
    expect(store.ops).toContainEqual(expect.objectContaining({ type: "session.end", endReason: "COMPLETED" }));
  });

  it("kick removes the candidate for good; skip sends them to the back", async () => {
    const { engine } = setup();
    await engine.join("a");
    await engine.join("b");
    await engine.join("c");
    await engine.ready("a");
    await engine.kick();
    expect(engine.statusOf("a")).toEqual({ kind: "none" });
    expect(engine.snapshot().slot.candidateId).toBe("b");
    await engine.skip();
    expect(engine.snapshot().slot.candidateId).toBe("c");
    expect(engine.statusOf("b")).toMatchObject({ kind: "queued", position: 1 });
  });

  it("start-next works while paused; end session does not auto-call while paused", async () => {
    const { engine } = setup();
    await engine.join("a");
    await engine.join("b");
    await engine.ready("a");
    await engine.setIntakePaused(true);
    await engine.endSession();
    expect(engine.snapshot().slot.state).toBe("EMPTY");
    await engine.tick();
    expect(engine.snapshot().slot.state).toBe("EMPTY");
    await engine.startNext();
    expect(engine.snapshot().slot.candidateId).toBe("b");
  });
});

describe("heartbeat and watchdog (FR-S6)", () => {
  it("marks disconnected after 20 s and frees the slot after a further 30 s", async () => {
    const { engine, events } = setup();
    await engine.join("a");
    await engine.join("b");
    await engine.ready("a");
    t += 19_000;
    await engine.tick();
    expect(engine.snapshot().slot.disconnectedAt).toBeNull();
    t += 1_000;
    await engine.tick();
    expect(engine.snapshot().slot.disconnectedAt).toBe(t);
    expect(events).toContainEqual({ type: "disconnected", candidateId: "a" });
    t += 29_000;
    await engine.tick();
    expect(engine.snapshot().slot.candidateId).toBe("a");
    t += 1_000;
    await engine.tick();
    expect(events).toContainEqual(expect.objectContaining({ type: "ended", candidateId: "a", reason: "DISCONNECTED" }));
    expect(engine.snapshot().slot).toMatchObject({ state: "RESERVED", candidateId: "b" });
  });

  it("a heartbeat during the grace period keeps the slot", async () => {
    const { engine, events } = setup();
    await engine.join("a");
    await engine.ready("a");
    t += 25_000;
    await engine.tick();
    expect(engine.snapshot().slot.disconnectedAt).not.toBeNull();
    engine.heartbeat("a");
    expect(events).toContainEqual({ type: "reconnected", candidateId: "a" });
    t += 10_000;
    await engine.tick();
    expect(engine.snapshot().slot).toMatchObject({ state: "OCCUPIED", disconnectedAt: null });
  });

  it("regular heartbeats keep the session alive", async () => {
    const { engine } = setup({ sessionMaxMs: 3_600_000 });
    await engine.join("a");
    await engine.ready("a");
    for (let i = 0; i < 100; i++) {
      t += 5_000;
      engine.heartbeat("a");
      await engine.tick();
    }
    expect(engine.snapshot().slot.state).toBe("OCCUPIED");
  });

  it("heartbeats from someone else are ignored", async () => {
    const { engine } = setup();
    await engine.join("a");
    await engine.ready("a");
    t += 60_000;
    engine.heartbeat("b");
    await engine.tick();
    expect(engine.snapshot().slot.state).toBe("EMPTY");
  });
});

describe("session limit (FR-S9)", () => {
  it("warns 60 s before the limit once, then ends with TIMEOUT", async () => {
    const { engine, events } = setup({ sessionMaxMs: 120_000, heartbeatTimeoutMs: 1e9 });
    await engine.join("a");
    await engine.ready("a");
    t += 60_000;
    await engine.tick();
    await engine.tick();
    expect(events.filter((e) => e.type === "ending-soon")).toEqual([{ type: "ending-soon", candidateId: "a", secondsLeft: 60 }]);
    t += 60_000;
    await engine.tick();
    expect(events).toContainEqual(expect.objectContaining({ type: "ended", reason: "TIMEOUT" }));
  });

  it("extend pushes the limit and re-arms the warning", async () => {
    const { engine, events } = setup({ sessionMaxMs: 120_000, heartbeatTimeoutMs: 1e9 });
    await engine.join("a");
    await engine.ready("a");
    t += 70_000;
    await engine.tick();
    await engine.extend(120_000);
    t += 60_000;
    await engine.tick();
    expect(engine.snapshot().slot.state).toBe("OCCUPIED");
    t += 70_000;
    await engine.tick();
    expect(events.filter((e) => e.type === "ending-soon")).toHaveLength(2);
  });
});

describe("queue management (FR-S7, FR-S8, host row actions)", () => {
  it("leaving updates positions", async () => {
    const { engine } = setup();
    await engine.join("a");
    await engine.join("b");
    await engine.join("c");
    await engine.leave("b");
    expect(engine.statusOf("c")).toMatchObject({ position: 1 });
  });

  it("the reserved candidate leaving calls the next", async () => {
    const { engine } = setup();
    await engine.join("a");
    await engine.join("b");
    await engine.leave("a");
    expect(engine.snapshot().slot.candidateId).toBe("b");
  });

  it("move up, move to back and remove", async () => {
    const { engine } = setup();
    await engine.join("holder");
    for (const c of ["a", "b", "c"]) await engine.join(c);
    const id = (c: string) => engine.snapshot().queue.find((e) => e.candidateId === c)!.id;
    await engine.moveUp(id("c"));
    expect(engine.snapshot().queue.map((e) => e.candidateId)).toEqual(["a", "c", "b"]);
    await engine.moveToBack(id("a"));
    expect(engine.snapshot().queue.map((e) => e.candidateId)).toEqual(["c", "b", "a"]);
    await engine.removeEntry(id("b"));
    expect(engine.snapshot().queue.map((e) => e.candidateId)).toEqual(["c", "a"]);
  });

  it("removeCandidate (ban) clears slot and queue", async () => {
    const { engine } = setup();
    await engine.join("a");
    await engine.join("b");
    await engine.removeCandidate("a");
    await engine.removeCandidate("b");
    expect(engine.snapshot()).toMatchObject({ slot: { state: "EMPTY" }, queue: [] });
  });
});

describe("persistence safety", () => {
  it("rolls back memory if the database write fails", async () => {
    const { engine, store } = setup();
    store.failNext = true;
    await expect(engine.join("a")).rejects.toThrow("db down");
    expect(engine.snapshot().slot.state).toBe("EMPTY");
    expect((await engine.join("a")).status).toBe("reserved");
  });

  it("restores state from a snapshot after restart", async () => {
    const { engine } = setup();
    await engine.join("a");
    await engine.join("b");
    await engine.ready("a");
    const snap = engine.snapshot();
    t += 100_000; // server was down for a while
    const revived = new SlotEngine(new MemStore(), clock, snap, {}, newId);
    await revived.tick();
    expect(revived.snapshot().slot).toMatchObject({ state: "OCCUPIED", candidateId: "a" }); // fresh heartbeat window
    expect(revived.statusOf("b")).toMatchObject({ kind: "queued", position: 1 });
  });
});
