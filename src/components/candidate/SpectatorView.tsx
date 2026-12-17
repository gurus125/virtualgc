"use client";
import { useCallback } from "react";
import { Track } from "livekit-client";
import { api } from "@/lib/api";
import { isHostIdentity, type TokenResponse } from "@/lib/livekit";
import { VideoTrack } from "@/components/media/VideoTrack";
import { useRoomSnapshot } from "@/components/media/useRoomTracks";
import { useCandidateRoom } from "./useCandidateRoom";

/** Read-only live view of the game screen for people waiting in the lobby/queue. */
export function SpectatorView() {
  const fetchToken = useCallback(() => api<TokenResponse>("/livekit/token", { mode: "spectator" }), []);
  const cand = useCandidateRoom("spectator", fetchToken);
  const snap = useRoomSnapshot(cand.room);
  const screen = snap.find(isHostIdentity, Track.Source.ScreenShare);
  return (
    <div className="relative aspect-video overflow-hidden rounded-xl bg-black" data-testid="spectator-view">
      {screen ? (
        <>
          <VideoTrack track={screen} className="h-full w-full" />
          <span className="absolute left-2 top-2 rounded bg-rose-600 px-2 py-0.5 text-xs font-bold">LIVE</span>
        </>
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-white/40">{cand.error ? "Live view unavailable" : cand.connected ? "The game screen is not being shared right now" : "Connecting…"}</div>
      )}
    </div>
  );
}
