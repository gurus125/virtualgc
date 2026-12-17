"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { fmtClock, useNow } from "@/lib/realtime";
import { requestCamMic, unlockAudio, type PermResult } from "@/lib/permissions";
import { ordinal, useCandidate } from "@/components/candidate/CandidateProvider";
import { PermissionHelp } from "@/components/candidate/PermissionHelp";
import { SpectatorView } from "@/components/candidate/SpectatorView";

export default function LobbyPage() {
  const router = useRouter();
  const { me, status, slot, offset, refresh, connected, ended } = useCandidate();
  const now = useNow(250) + offset;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [perm, setPerm] = useState<Extract<PermResult, { ok: false }> | null>(null);
  const [watch, setWatch] = useState(true);

  useEffect(() => {
    if (status?.kind === "live") router.replace("/session");
    else if (ended) router.replace(`/done?reason=${encodeURIComponent(ended)}`);
  }, [status, ended, router]);

  // Vibrate + title flash when it's their turn
  useEffect(() => {
    if (status?.kind !== "reserved") return;
    navigator.vibrate?.([300, 150, 300]);
    const old = document.title;
    document.title = "⏰ Your turn!";
    return () => {
      document.title = old;
    };
  }, [status?.kind]);

  if (!me || !status) return <main className="flex min-h-dvh items-center justify-center text-white/50">Loading…</main>;
  const c = me.candidate;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const ready = () =>
    run(async () => {
      unlockAudio(); // must happen inside this tap
      const r = await requestCamMic();
      if (!r.ok) {
        setPerm(r);
        return;
      }
      setPerm(null);
      await api("/slot/ready", {});
      router.push("/session");
    });

  // Consent screen before the first session (section 11)
  if (!c.consentAt)
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
        <h1 className="text-2xl font-bold">Before you play</h1>
        <div className="card space-y-3 text-white/80">
          <p>Your camera video and voice will be streamed to the host and used in the game.</p>
          <p>Sessions are not recorded unless stated.</p>
          <p className="text-sm text-white/50">We store your name, contact details and session times. You can delete your account at any time from this page.</p>
        </div>
        <button className="btn btn-primary py-3 text-lg" disabled={busy} onClick={() => run(async () => { await api("/consent", {}); await refresh(); })} data-testid="consent-btn">
          I agree
        </button>
      </main>
    );

  return (
    <main className="mx-auto max-w-md space-y-4 p-4 pb-10">
      <header className="flex items-center justify-between">
        <div>
          <p className="text-lg font-bold">{c.name}</p>
          <p className="font-mono text-sm text-white/50" data-testid="display-id">{c.displayId}</p>
        </div>
        <span className={`flex items-center gap-1.5 text-xs ${connected ? "text-emerald-400" : "text-amber-400"}`}>
          <span className={`h-2 w-2 rounded-full ${connected ? "bg-emerald-400" : "bg-amber-400"}`} />
          {connected ? "Online" : "Connecting"}
        </span>
      </header>

      {c.status === "PENDING_APPROVAL" && (
        <div className="card text-center">
          <p className="font-semibold">Waiting for staff approval</p>
          <p className="text-sm text-white/60">You can join once the game staff approve your registration.</p>
          <button className="btn btn-ghost mt-3" onClick={refresh}>Check again</button>
        </div>
      )}

      {c.status === "ACTIVE" && status.kind === "none" && (
        <div className="card space-y-3 text-center">
          <p className="text-white/70">{slot?.state === "EMPTY" && !slot.queueLength ? "The game is free right now." : `${slot?.queueLength ?? 0} waiting in line.`}</p>
          <button className="btn btn-primary w-full py-4 text-xl" disabled={busy} onClick={() => run(() => api("/queue/join", {}))} data-testid="join-btn">
            Join game
          </button>
        </div>
      )}

      {status.kind === "queued" && (
        <div className="card space-y-2 text-center" data-testid="queued">
          <p className="text-white/60">You are</p>
          <p className="text-5xl font-black" data-testid="position">{ordinal(status.position)}</p>
          <p className="text-white/60">in line{slot?.intakePaused ? " · the host is taking a short break" : ""}</p>
          <p className="text-xs text-white/40">Keep this page open. Your phone will vibrate when it&apos;s your turn.</p>
          <button className="btn btn-ghost mt-2" disabled={busy} onClick={() => run(() => api("/queue/leave", {}))} data-testid="leave-btn">Leave queue</button>
        </div>
      )}

      {status.kind === "reserved" && (
        <div className="card space-y-4 border-amber-400 text-center" data-testid="reserved">
          <p className="text-2xl font-bold text-amber-300">It&apos;s your turn!</p>
          <p className="font-mono text-6xl font-black tabular-nums" data-testid="countdown">{fmtClock(status.expiresAt - now)}</p>
          <div className="space-y-1 text-left text-sm text-white/70">
            <p>When you tap the button, your phone will ask to use the <b>camera</b> and <b>microphone</b>. Please tap <b>Allow</b>.</p>
            <p>Hold the phone upright at face height, in good light. Headphones help.</p>
          </div>
          {perm && <PermissionHelp result={perm} />}
          <button className="btn btn-primary w-full py-4 text-xl" disabled={busy} onClick={ready} data-testid="ready-btn">
            I&apos;m ready
          </button>
          <button className="text-sm text-white/40 underline" disabled={busy} onClick={() => run(() => api("/queue/leave", {}))}>Give up my turn</button>
        </div>
      )}

      {error && <p className="text-center text-sm text-rose-400" role="alert">{error}</p>}

      {c.status === "ACTIVE" && status.kind !== "reserved" && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white/70">Live game{slot?.currentCandidate ? ` · ${slot.currentCandidate.displayId} playing` : ""}</h2>
            <button className="text-xs text-white/50 underline" onClick={() => setWatch(!watch)}>{watch ? "Hide (save data)" : "Watch"}</button>
          </div>
          {watch && <SpectatorView />}
        </section>
      )}

      <footer className="flex flex-wrap justify-center gap-4 pt-4 text-xs text-white/40">
        <Link href="/guide" className="underline">How to play</Link>
        <button className="underline" onClick={async () => { await api("/auth/logout", {}); router.replace("/login"); }}>Log out</button>
        <button className="underline" onClick={async () => {
          if (!confirm("Delete your account and all your data? This cannot be undone.")) return;
          await api("/me/delete", {});
          router.replace("/");
        }}>Delete my account</button>
      </footer>
    </main>
  );
}
