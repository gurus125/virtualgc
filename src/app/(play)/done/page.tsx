"use client";
import { Suspense, useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCandidate } from "@/components/candidate/CandidateProvider";

const TEXT: Record<string, { title: string; body: string }> = {
  COMPLETED: { title: "Thanks for playing!", body: "Your session has ended." },
  TIMEOUT: { title: "Time's up!", body: "Your session reached the time limit. Thanks for playing." },
  KICKED: { title: "Session ended", body: "The host ended your session." },
  SKIPPED: { title: "You were moved back in line", body: "The host gave the turn to the next person. You are still in the queue." },
  DISCONNECTED: { title: "Connection lost", body: "We lost the connection to your phone, so your turn ended. You can join the queue again." },
  NO_SHOW: { title: "Turn missed", body: "You didn't tap “I'm ready” in time. You can join the queue again." },
};

function Done() {
  const reason = useSearchParams().get("reason") ?? "COMPLETED";
  const { clearEnded } = useCandidate();
  useEffect(() => clearEnded(), [clearEnded]);
  const t = TEXT[reason] ?? TEXT.COMPLETED;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center" data-testid="done">
      <h1 className="text-3xl font-bold">{t.title}</h1>
      <p className="text-white/70">{t.body}</p>
      <Link href="/lobby" className="btn btn-primary">Back to lobby</Link>
    </main>
  );
}

export default function DonePage() {
  return (
    <Suspense>
      <Done />
    </Suspense>
  );
}
