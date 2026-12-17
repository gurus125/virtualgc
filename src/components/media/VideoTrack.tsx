"use client";
import { useEffect, useRef } from "react";
import type { Track } from "livekit-client";

/** Renders a LiveKit video track. Always playsInline + muted (iOS Safari requirement). */
export function VideoTrack({
  track,
  className,
  mirror,
  fit = "contain",
}: {
  track: Track | null | undefined;
  className?: string;
  mirror?: boolean;
  fit?: "contain" | "cover";
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !track) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={className}
      style={{ objectFit: fit, transform: mirror ? "scaleX(-1)" : undefined }}
    />
  );
}

/** Plays a remote audio track. `volume` 0..1. */
export function AudioTrack({ track, volume = 1 }: { track: Track | null | undefined; volume?: number }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !track) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  useEffect(() => {
    if (ref.current) ref.current.volume = volume;
  }, [volume]);
  return <audio ref={ref} autoPlay playsInline />;
}
