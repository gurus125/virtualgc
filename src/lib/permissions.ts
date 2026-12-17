"use client";

export type PermResult = { ok: true } | { ok: false; kind: "denied" | "notfound" | "insecure" | "busy" | "other"; message: string };

/** Ask for camera + microphone once (FR-P1) so we can explain problems before going live. */
export async function requestCamMic(): Promise<PermResult> {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    return { ok: false, kind: "insecure", message: "This page must be opened over https:// to use the camera." };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    stream.getTracks().forEach((t) => t.stop());
    return { ok: true };
  } catch (e) {
    const name = (e as DOMException)?.name;
    if (name === "NotAllowedError" || name === "SecurityError") return { ok: false, kind: "denied", message: "Camera or microphone permission was blocked." };
    if (name === "NotFoundError" || name === "OverconstrainedError") return { ok: false, kind: "notfound", message: "No camera or microphone was found." };
    if (name === "NotReadableError" || name === "AbortError") return { ok: false, kind: "busy", message: "Another app is using the camera. Close it and try again." };
    return { ok: false, kind: "other", message: (e as Error)?.message ?? "Could not start the camera." };
  }
}

/** Unlock audio playback inside a user tap (FR-P6, iOS Safari). */
export function unlockAudio() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
    void ctx.resume().then(() => setTimeout(() => ctx.close(), 500));
  } catch {}
}

export function platform(): "ios" | "android" | "other" {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (ua.includes("Mac") && "ontouchend" in document)) return "ios";
  if (/Android/.test(ua)) return "android";
  return "other";
}
