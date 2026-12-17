"use client";
import { useState } from "react";
import { useCandidateRoom } from "@/components/candidate/useCandidateRoom";
import { CandidateStage } from "@/components/candidate/CandidateStage";

// Phase 1 proof-of-concept candidate page.
export default function SessionPage() {
  const [started, setStarted] = useState(false);
  const cand = useCandidateRoom(started ? "player" : null, async () => {
    const r = await fetch("/api/livekit/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: "candidate" }) });
    return r.json();
  });
  if (!started)
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <button className="btn btn-primary text-lg" onClick={() => setStarted(true)} data-testid="ready-btn">I&apos;m ready</button>
      </main>
    );
  return (
    <>
      {cand.error && <p className="p-3 text-rose-400">{cand.error}</p>}
      <CandidateStage cand={cand} />
    </>
  );
}
