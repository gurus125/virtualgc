"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Socket } from "socket.io-client";
import { api, ApiError } from "@/lib/api";
import { useRealtime } from "@/lib/realtime";

export type Me = {
  candidate: { id: string; displayId: string; name: string; email: string | null; phone: string | null; status: "ACTIVE" | "BANNED" | "PENDING_APPROVAL"; consentAt: string | null };
  settings: { requirePortrait: boolean; reservationSeconds: number };
};
export type Status =
  | { kind: "none" }
  | { kind: "queued"; position: number; total: number }
  | { kind: "reserved"; expiresAt: number }
  | { kind: "live"; sessionId: string; endsAt: number; startedAt: number };
export type PublicSlot = { state: string; currentCandidate: { displayId: string } | null; sessionStartedAt: number | null; intakePaused: boolean; queueLength: number };

type Ctx = {
  me: Me | null;
  status: Status | null;
  slot: PublicSlot | null;
  offset: number; // serverNow - Date.now()
  banner: string | null;
  endingSoon: number | null;
  ended: string | null;
  connected: boolean;
  socket: Socket | null;
  refresh: () => Promise<void>;
  clearEnded: () => void;
};

const CandidateCtx = createContext<Ctx | null>(null);
export const useCandidate = () => {
  const c = useContext(CandidateCtx);
  if (!c) throw new Error("useCandidate outside provider");
  return c;
};

/** Holds the candidate's login, realtime connection and heartbeat across lobby/session/done pages. */
export function CandidateProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [slot, setSlot] = useState<PublicSlot | null>(null);
  const [offset, setOffset] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const [endingSoon, setEndingSoon] = useState<number | null>(null);
  const [ended, setEnded] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await api<Me & { slot: Status }>("/me");
      setMe({ candidate: r.candidate, settings: r.settings });
      setStatus(r.slot);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) router.replace("/login");
    }
  }, [router]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const rt = useRealtime(me && me.candidate.status !== "BANNED" ? "candidate" : null, {
    "you:status": (s: Status & { serverNow: number }) => {
      setOffset(s.serverNow - Date.now());
      setStatus(s);
      if (s.kind !== "live") {
        setBanner(null);
        setEndingSoon(null);
      }
    },
    "slot:update": (s: PublicSlot) => setSlot(s),
    "host:message": (m: { text: string }) => setBanner(m.text || null),
    "session:ending-soon": (m: { secondsLeft: number }) => setEndingSoon(m.secondsLeft),
    "session:ended": (m: { reason: string }) => setEnded(m.reason),
    "account:blocked": (m: { reason: string }) => setBlocked(m.reason),
  });

  // FR-S6: heartbeat every 5 s while it's this candidate's turn.
  const live = status?.kind === "live";
  const sockRef = useRef(rt.socket);
  sockRef.current = rt.socket;
  useEffect(() => {
    if (!live) return;
    const beat = () => sockRef.current?.emit("heartbeat");
    beat();
    const t = setInterval(beat, 5000);
    const onVis = () => document.visibilityState === "visible" && beat();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [live, rt.connected]);

  if (blocked || me?.candidate.status === "BANNED")
    return (
      <main className="flex min-h-dvh items-center justify-center p-6 text-center">
        <div className="card max-w-sm space-y-2">
          <h1 className="text-xl font-bold">{blocked === "deleted" ? "Account deleted" : "Account blocked"}</h1>
          <p className="text-white/60">{blocked === "deleted" ? "Your account and data were deleted." : "Please contact the game staff."}</p>
        </div>
      </main>
    );

  return (
    <CandidateCtx.Provider
      value={{ me, status, slot, offset, banner, endingSoon, ended, connected: rt.connected, socket: rt.socket, refresh, clearEnded: () => setEnded(null) }}
    >
      {children}
    </CandidateCtx.Provider>
  );
}

export function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
