"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import type { TokenResponse } from "@/lib/livekit";
import { fmtClock, useNow } from "@/lib/realtime";
import { useWakeLock } from "@/lib/wakeLock";
import { useCandidate } from "@/components/candidate/CandidateProvider";
import { useCandidateRoom } from "@/components/candidate/useCandidateRoom";
import { CandidateStage } from "@/components/candidate/CandidateStage";

export default function SessionPage() {
  const router = useRouter();
  const { me, status, offset, banner, endingSoon, ended, refresh } = useCandidate();
  const live = status?.kind === "live";
  const now = useNow(500) + offset;
  const [returned, setReturned] = useState(false);
  const [landscape, setLandscape] = useState(false);

  useEffect(() => {
    if (ended) router.replace(`/done?reason=${encodeURIComponent(ended)}`);
    else if (status && !live) router.replace("/lobby");
  }, [ended, status, live, router]);

  const fetchToken = useCallback(() => api<TokenResponse>("/livekit/token", { mode: "player" }), []);
  const cand = useCandidateRoom(live ? "player" : null, fetchToken);
  const wakeOk = useWakeLock(live);

  // FR-P8: coming back from background / screen lock
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 1500) {
        setReturned(true);
        refresh();
        setTimeout(() => setReturned(false), 6000);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [refresh]);

  useEffect(() => {
    const mq = window.matchMedia("(orientation: landscape)");
    const f = () => setLandscape(mq.matches);
    f();
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);

  if (!live || !status || status.kind !== "live") return <main className="flex min-h-dvh items-center justify-center text-white/50">Connecting…</main>;

  const left = status.endsAt - now;
  const warn = left <= 60_000 || endingSoon !== null;

  return (
    <div className="relative">
      <CandidateStage cand={cand} banner={banner} timer={fmtClock(left)} timerWarn={warn} />
      <div className="pointer-events-none absolute inset-x-0 top-0 space-y-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]" style={{ marginTop: banner ? 72 : 0 }}>
        {warn && left > 0 && <div className="rounded-lg bg-amber-500 px-3 py-1.5 text-center text-sm font-semibold text-black" data-testid="ending-soon">Less than a minute left</div>}
        {returned && <div className="rounded-lg bg-rose-600 px-3 py-1.5 text-center text-sm">You left the page. Keep this page open during your turn. Reconnecting…</div>}
        {me?.settings.requirePortrait && landscape && <div className="rounded-lg bg-sky-600 px-3 py-1.5 text-center text-sm">Please hold your phone upright (portrait)</div>}
        {!wakeOk && <div className="rounded-lg bg-white/15 px-3 py-1.5 text-center text-xs">Tip: keep tapping the screen now and then so it doesn&apos;t lock</div>}
        {cand.error && <div className="pointer-events-auto rounded-lg bg-rose-600 px-3 py-1.5 text-center text-sm">Camera problem: {cand.error}</div>}
      </div>
    </div>
  );
}
