import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { emptySlot, type Op, type Snapshot, type Store } from "./engine";

const d = (n: number | null | undefined) => (n === null || n === undefined ? null : new Date(n));

/** Writes each command's ops in a single transaction. */
export class PrismaStore implements Store {
  async apply(ops: Op[]) {
    const writes: Prisma.PrismaPromise<unknown>[] = [];
    for (const op of ops) {
      switch (op.type) {
        case "entry.create":
          writes.push(
            prisma.queueEntry.create({
              data: {
                id: op.entry.id,
                candidateId: op.entry.candidateId,
                joinedAt: new Date(op.entry.joinedAt),
                sortKey: op.entry.sortKey,
                status: op.status,
                reservedUntil: d(op.reservedUntil),
              },
            }),
          );
          break;
        case "entry.update":
          writes.push(
            prisma.queueEntry.update({
              where: { id: op.id },
              data: {
                ...(op.status && { status: op.status }),
                ...(op.sortKey !== undefined && { sortKey: op.sortKey }),
                ...(op.reservedUntil !== undefined && { reservedUntil: d(op.reservedUntil) }),
                ...(op.endedAt !== undefined && { endedAt: d(op.endedAt) }),
              },
            }),
          );
          break;
        case "session.create":
          writes.push(
            prisma.session.create({
              data: {
                id: op.id,
                candidateId: op.candidateId,
                startedAt: new Date(op.startedAt),
                endedAt: d(op.endedAt),
                endReason: op.endReason ?? null,
              },
            }),
          );
          break;
        case "session.end":
          writes.push(prisma.session.update({ where: { id: op.id }, data: { endedAt: new Date(op.endedAt), endReason: op.endReason } }));
          break;
        case "slot.save": {
          const s = op.slot;
          const data = {
            state: s.state,
            currentCandidateId: s.candidateId,
            currentEntryId: s.entryId,
            currentSessionId: s.sessionId,
            reservedUntil: d(s.reservedUntil),
            sessionStartedAt: d(s.sessionStartedAt),
            sessionEndsAt: d(s.sessionEndsAt),
            intakePaused: op.intakePaused,
          };
          writes.push(prisma.slotState.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data }));
          break;
        }
      }
    }
    await prisma.$transaction(writes);
  }
}

/** Rebuild the engine's state from the database on startup. */
export async function loadSnapshot(): Promise<Snapshot> {
  const row = await prisma.slotState.findUnique({ where: { id: 1 } });
  const open = await prisma.queueEntry.findMany({ where: { status: { in: ["WAITING", "RESERVED"] } }, orderBy: { sortKey: "asc" } });
  const holder = open.find((e) => e.status === "RESERVED");
  const slot = emptySlot();
  if (row && row.state !== "EMPTY" && holder && row.currentCandidateId === holder.candidateId) {
    Object.assign(slot, {
      state: row.state,
      candidateId: row.currentCandidateId,
      entryId: holder.id,
      sessionId: row.currentSessionId,
      reservedAt: row.reservedUntil ? row.reservedUntil.getTime() - 60_000 : null,
      reservedUntil: row.reservedUntil?.getTime() ?? null,
      sessionStartedAt: row.sessionStartedAt?.getTime() ?? null,
      sessionEndsAt: row.sessionEndsAt?.getTime() ?? null,
    });
  } else if (holder) {
    // Inconsistent leftovers (should not happen): put the holder back at the front of the queue.
    await prisma.queueEntry.update({ where: { id: holder.id }, data: { status: "WAITING" } });
    holder.status = "WAITING";
  }
  return {
    slot,
    intakePaused: row?.intakePaused ?? false,
    queue: open
      .filter((e) => e.status === "WAITING")
      .map((e) => ({ id: e.id, candidateId: e.candidateId, joinedAt: e.joinedAt.getTime(), sortKey: e.sortKey })),
  };
}
