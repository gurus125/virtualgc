"use client";
import { useEffect, useState } from "react";

/** Keep the screen awake while `active` (FR-P3). Returns false when unsupported, so the UI can show a hint. */
export function useWakeLock(active: boolean) {
  const [supported, setSupported] = useState(true);
  useEffect(() => {
    if (!active) return;
    if (!("wakeLock" in navigator)) {
      setSupported(false);
      return;
    }
    let lock: WakeLockSentinel | null = null;
    let stop = false;
    const acquire = async () => {
      try {
        if (document.visibilityState === "visible" && !stop) lock = await navigator.wakeLock.request("screen");
      } catch {
        setSupported(false);
      }
    };
    const onVis = () => document.visibilityState === "visible" && acquire();
    acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop = true;
      document.removeEventListener("visibilitychange", onVis);
      lock?.release().catch(() => {});
    };
  }, [active]);
  return supported;
}
