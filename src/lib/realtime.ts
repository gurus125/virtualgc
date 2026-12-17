"use client";
import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

type Handlers = Record<string, (payload: any) => void>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Socket.IO connection that re-attaches handlers without reconnecting. */
export function useRealtime(as: "host" | "candidate" | "obs" | null, handlers: Handlers, auth: Record<string, string> = {}) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef(handlers);
  ref.current = handlers;
  const authKey = JSON.stringify(auth);

  useEffect(() => {
    if (!as) return;
    const s = io({ auth: { as, ...JSON.parse(authKey) }, transports: ["websocket", "polling"], reconnectionDelayMax: 5000 });
    s.on("connect", () => {
      setConnected(true);
      setError(null);
    });
    s.on("disconnect", () => setConnected(false));
    s.on("connect_error", (e) => setError(e.message));
    s.onAny((event, payload) => ref.current[event]?.(payload));
    setSocket(s);
    return () => {
      s.disconnect();
      setSocket(null);
    };
  }, [as, authKey]);

  return { socket, connected, error };
}

/** Ticks every `ms` so countdowns re-render. */
export function useNow(ms = 500) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function fmtClock(msLeft: number) {
  const s = Math.max(0, Math.ceil(msLeft / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
