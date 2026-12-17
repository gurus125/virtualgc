"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { fmtClock, useNow, useRealtime } from "@/lib/realtime";
import type { TokenResponse } from "@/lib/livekit";
import { useHostRoom, type ShareSettings } from "./useHostRoom";
import { HostMediaPanel } from "./HostMediaPanel";
import { HostNav } from "./HostNav";

type Cand = { id: string; displayId: string; name: string };
type SlotView = {
  state: "EMPTY" | "RESERVED" | "OCCUPIED";
  currentCandidate: Cand | null;
  reservedUntil: number | null;
  sessionStartedAt: number | null;
  sessionEndsAt: number | null;
  disconnected: boolean;
  intakePaused: boolean;
  serverNow?: number;
};
type QueueRow = { entryId: string; position: number; joinedAt: number; candidate: Cand };
type Toast = { id: number; text: string; tone: "info" | "warn" };

const QUICK = ["Look up", "Look down", "Look left", "Look right", "Look straight", "Come closer", "Move back", "Hold still", "Blink", "Smile"];

function beep() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.15, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.25);
  } catch {}
}

export function HostDashboard() {
  const router = useRouter();
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [slot, setSlot] = useState<SlotView | null>(null);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [offset, setOffset] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [sound, setSound] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [lastSent, setLastSent] = useState<string | null>(null);
  const [shareDefaults, setShareDefaults] = useState<Partial<ShareSettings>>();
  const [obsToken, setObsToken] = useState<string | null>(null);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const now = useNow(500) + offset;

  useEffect(() => {
    api<{ obsToken: string }>("/host/me")
      .then((me) => {
        setAuthed(true);
        setObsToken(me.obsToken);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace("/host/login");
        else setAuthed(true);
      });
    api<{ defaultResolution: ShareSettings["resolution"]; defaultFps: ShareSettings["fps"] }>("/host/settings")
      .then((s) => setShareDefaults({ resolution: s.defaultResolution, fps: s.defaultFps }))
      .catch(() => {});
  }, [router]);

  const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  const rt = useRealtime(authed ? "host" : null, {
    "slot:update": (s: SlotView) => {
      setSlot(s);
      if (s.serverNow) setOffset(s.serverNow - Date.now());
    },
    "queue:update": (q: { entries: QueueRow[] }) => setQueue(q.entries),
    "host:notify": (n: { kind: string; candidate?: Cand; position?: number; reason?: string }) => {
      const who = n.candidate ? `${n.candidate.name} (${n.candidate.displayId})` : "Candidate";
      if (n.kind === "joined") {
        toast(`${who} joined the queue (#${n.position})`);
        if (soundRef.current) beep();
      } else if (n.kind === "disconnected") toast(`${who} lost connection. Waiting 30 s for them to come back…`, "warn");
      else if (n.kind === "reconnected") toast(`${who} reconnected`);
      else if (n.kind === "ended") toast(`${who}: turn ended (${n.reason?.toLowerCase().replace("_", "-")})`);
    },
  });

  const fetchToken = useCallback(() => api<TokenResponse>("/host/livekit-token", {}), []);
  const host = useHostRoom(fetchToken);

  const act = async (path: string, body: unknown = {}) => {
    setBusy(true);
    try {
      await api(path, body);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "warn");
    } finally {
      setBusy(false);
    }
  };

  const send = (text: string) => {
    rt.socket?.emit("host:send-message", { text }, (r: { ok: boolean }) => {
      if (r?.ok) setLastSent(text || null);
      else toast("No active session to send to", "warn");
    });
  };

  const obsUrl = useMemo(() => (obsToken && typeof window !== "undefined" ? `${window.location.origin}/host/obs-feed?token=${obsToken}` : ""), [obsToken]);

  if (!authed) return <div className="p-6 text-white/50">Loading…</div>;

  const s = slot;
  const live = s?.state === "OCCUPIED";
  const stateColor = s?.state === "OCCUPIED" ? "bg-emerald-500" : s?.state === "RESERVED" ? "bg-amber-400" : "bg-white/20";

  return (
    <>
      <HostNav />
      <main className="mx-auto max-w-7xl space-y-4 p-4">
        {!rt.connected && <div className="rounded-lg bg-amber-500/20 px-3 py-2 text-sm text-amber-200">Realtime connection lost. Reconnecting…</div>}

        <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          {/* Slot status + controls */}
          <section className="card space-y-4" data-testid="slot-panel">
            <div className="flex flex-wrap items-center gap-3">
              <span className={`rounded-full px-3 py-1 text-sm font-bold text-black ${stateColor}`} data-testid="slot-state">{s?.state ?? "…"}</span>
              {s?.currentCandidate && (
                <span className="text-lg" data-testid="slot-candidate">
                  <b>{s.currentCandidate.name}</b> <span className="text-white/50">{s.currentCandidate.displayId}</span>
                </span>
              )}
              {s?.intakePaused && <span className="rounded-full bg-rose-500/20 px-3 py-1 text-sm text-rose-300">Intake paused</span>}
            </div>
            {s?.state === "RESERVED" && s.reservedUntil && (
              <p className="text-amber-300">Waiting for the candidate to tap “I’m ready”: {fmtClock(s.reservedUntil - now)}</p>
            )}
            {live && s.sessionStartedAt && s.sessionEndsAt && (
              <div className="flex flex-wrap gap-6 font-mono text-2xl tabular-nums">
                <span title="Elapsed">⏱ {fmtClock(now - s.sessionStartedAt)}</span>
                <span className={s.sessionEndsAt - now < 60_000 ? "text-amber-400" : "text-white/60"} title="Remaining">
                  ⌛ {fmtClock(s.sessionEndsAt - now)} left
                </span>
              </div>
            )}
            {s?.disconnected && <p className="rounded-lg bg-rose-500/20 px-3 py-2 text-rose-200">Candidate disconnected. The slot is held for 30 seconds in case they come back.</p>}
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary" disabled={busy || s?.state !== "EMPTY" || queue.length === 0} onClick={() => act("/host/start-next")} data-testid="start-next">
                ▶ Start next
              </button>
              <button className="btn btn-ghost" disabled={busy || s?.state === "EMPTY"} onClick={() => act("/host/end-session")} data-testid="end-session">
                ■ End session
              </button>
              <button className="btn btn-ghost" disabled={busy || s?.state === "EMPTY"} onClick={() => act("/host/skip")} title="Send to the back of the queue" data-testid="skip">
                ⤼ Skip
              </button>
              <button className="btn btn-danger" disabled={busy || s?.state === "EMPTY"} onClick={() => confirm("Kick this candidate? They will not be put back in the queue.") && act("/host/kick")} data-testid="kick">
                ✕ Kick
              </button>
              <button className="btn btn-ghost" disabled={busy || !live} onClick={() => act("/host/extend", { minutes: 2 })} data-testid="extend">
                +2 min
              </button>
              <button className={`btn ${s?.intakePaused ? "btn-danger" : "btn-ghost"}`} disabled={busy || !s} onClick={() => act("/host/pause-intake", { paused: !s?.intakePaused })} data-testid="pause-intake">
                {s?.intakePaused ? "▶ Resume intake" : "⏸ Pause intake"}
              </button>
            </div>

            {/* Text instruction pusher */}
            <div className="space-y-2 border-t border-white/10 pt-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white/70">Instruction banner on candidate&apos;s phone</h3>
                {lastSent && <span className="text-xs text-white/50">Showing: “{lastSent}”</span>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK.map((q) => (
                  <button key={q} className="btn btn-ghost px-3 py-1 text-sm" disabled={!live} onClick={() => send(q)}>{q}</button>
                ))}
                <button className="btn btn-ghost px-3 py-1 text-sm text-white/50" disabled={!live} onClick={() => send("")}>Clear</button>
              </div>
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (msg.trim()) { send(msg.trim()); setMsg(""); } }}>
                <input className="input" maxLength={120} placeholder="Type a short instruction…" value={msg} onChange={(e) => setMsg(e.target.value)} disabled={!live} data-testid="msg-input" />
                <button className="btn btn-primary" disabled={!live || !msg.trim()} data-testid="msg-send">Send</button>
              </form>
            </div>
          </section>

          {/* Queue */}
          <section className="card" data-testid="queue-panel">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold">Queue <span className="text-white/50">({queue.length})</span></h2>
              <label className="flex items-center gap-2 text-sm text-white/60"><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> Sound on join</label>
            </div>
            {queue.length === 0 ? (
              <p className="py-6 text-center text-sm text-white/40">Nobody is waiting.</p>
            ) : (
              <ol className="max-h-[420px] space-y-1 overflow-y-auto">
                {queue.map((q) => (
                  <li key={q.entryId} className="flex items-center gap-2 rounded-lg bg-white/[0.04] px-3 py-2" data-testid="queue-row">
                    <span className="w-6 text-right font-mono text-white/40">{q.position}</span>
                    <span className="min-w-0 flex-1 truncate"><b>{q.candidate.name}</b> <span className="text-xs text-white/50">{q.candidate.displayId}</span></span>
                    <span className="font-mono text-xs text-white/40" title="Waiting">{fmtClock(now - q.joinedAt)}</span>
                    <button className="rounded px-1.5 text-white/60 hover:bg-white/10 disabled:opacity-20" disabled={q.position === 1} title="Move up" onClick={() => act("/host/queue/move-up", { entryId: q.entryId })}>↑</button>
                    <button className="rounded px-1.5 text-white/60 hover:bg-white/10" title="Send to back" onClick={() => act("/host/queue/move-to-back", { entryId: q.entryId })}>⤓</button>
                    <button className="rounded px-1.5 text-white/60 hover:bg-white/10" title="Remove from queue" onClick={() => act("/host/queue/remove", { entryId: q.entryId })}>✕</button>
                    <button className="rounded px-1.5 text-rose-400 hover:bg-rose-500/20" title="Ban" onClick={() => confirm(`Ban ${q.candidate.name}? They will not be able to join again until unbanned.`) && act("/host/ban", { candidateId: q.candidate.id })}>⛔</button>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <HostMediaPanel host={host} defaults={shareDefaults} />

        {obsUrl && (
          <details className="card text-sm">
            <summary className="cursor-pointer font-semibold">OBS Browser Source URL</summary>
            <p className="mt-2 text-white/60">Paste into OBS → Sources → + → Browser. Width 1280, height 720. Keep this URL secret. Change it in Settings.</p>
            <div className="mt-2 flex gap-2">
              <input className="input font-mono text-xs" readOnly value={obsUrl} onFocus={(e) => e.target.select()} data-testid="obs-url" />
              <button className="btn btn-ghost" onClick={() => navigator.clipboard.writeText(obsUrl).then(() => toast("Copied"))}>Copy</button>
            </div>
          </details>
        )}
      </main>

      <div className="fixed bottom-4 right-4 z-20 space-y-2">
        {toasts.map((t) => (
          <div key={t.id} className={`max-w-sm rounded-lg px-4 py-2 text-sm shadow-xl ${t.tone === "warn" ? "bg-amber-500 text-black" : "bg-white text-black"}`}>{t.text}</div>
        ))}
      </div>
    </>
  );
}
