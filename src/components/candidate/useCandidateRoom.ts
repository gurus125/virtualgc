"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ConnectionState,
  DisconnectReason,
  LocalVideoTrack,
  Room,
  RoomEvent,
  Track,
  facingModeFromLocalTrack,
} from "livekit-client";
import { MIC_CONSTRAINTS, newRoom, type TokenResponse } from "@/lib/livekit";

export type CandidateRoomMode = "spectator" | "player";

/**
 * Candidate's LiveKit connection.
 * - spectator: subscribe-only, watches the game screen share.
 * - player: publishes front camera (640x480@30) + mic, sees game screen + hears host.
 */
export function useCandidateRoom(
  mode: CandidateRoomMode | null,
  fetchToken: (mode: CandidateRoomMode) => Promise<TokenResponse>,
  opts: { onKicked?: () => void } = {},
) {
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [camTrack, setCamTrack] = useState<LocalVideoTrack | null>(null);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [micOn, setMicOn] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);
  const fetchRef = useRef(fetchToken);
  fetchRef.current = fetchToken;
  const kickedRef = useRef(opts.onKicked);
  kickedRef.current = opts.onKicked;

  useEffect(() => {
    if (!mode) return;
    const r = newRoom({
      videoCaptureDefaults: { facingMode: "user", resolution: { width: 640, height: 480, frameRate: 30 } },
      audioCaptureDefaults: MIC_CONSTRAINTS,
      publishDefaults: { simulcast: false, videoEncoding: { maxBitrate: 1_200_000, maxFramerate: 30 } },
    });
    let cancelled = false;
    r.on(RoomEvent.Reconnecting, () => setReconnecting(true));
    r.on(RoomEvent.Reconnected, () => setReconnecting(false));
    r.on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
      if (reason === DisconnectReason.PARTICIPANT_REMOVED) kickedRef.current?.();
    });
    (async () => {
      try {
        const t = await fetchRef.current(mode);
        if (cancelled) return;
        // Spectators only pull the game screen; players auto-subscribe to everything allowed.
        await r.connect(t.url, t.token, { autoSubscribe: mode === "player" });
        if (cancelled) return r.disconnect();
        if (mode === "spectator") {
          const subscribeScreens = () => {
            for (const p of r.remoteParticipants.values())
              for (const pub of p.trackPublications.values())
                if (pub.source === Track.Source.ScreenShare && !pub.isSubscribed) pub.setSubscribed(true);
          };
          r.on(RoomEvent.TrackPublished, subscribeScreens);
          r.on(RoomEvent.ParticipantConnected, subscribeScreens);
          subscribeScreens();
        } else {
          // Privacy: only the host and the OBS feed may subscribe to this candidate's camera/mic.
          r.localParticipant.setTrackSubscriptionPermissions(false, [
            { participantIdentity: "host", allowAll: true },
            { participantIdentity: "obs-feed", allowAll: true },
          ]);
          await r.localParticipant.enableCameraAndMicrophone();
          const pub = r.localParticipant.getTrackPublication(Track.Source.Camera);
          setCamTrack((pub?.track as LocalVideoTrack) ?? null);
        }
        setRoom(r);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      setRoom(null);
      setCamTrack(null);
      r.disconnect();
    };
  }, [mode]);

  const switchCamera = useCallback(async () => {
    if (!camTrack) return;
    const current = facingModeFromLocalTrack(camTrack).facingMode;
    const next = current === "environment" ? "user" : "environment";
    await camTrack.restartTrack({ facingMode: next, resolution: { width: 640, height: 480, frameRate: 30 } });
    setFacing(next);
  }, [camTrack]);

  const toggleMic = useCallback(async () => {
    if (!room) return;
    const next = !micOn;
    await room.localParticipant.setMicrophoneEnabled(next);
    setMicOn(next);
  }, [room, micOn]);

  const startAudio = useCallback(async () => {
    await room?.startAudio();
  }, [room]);

  return {
    room,
    connected: room?.state === ConnectionState.Connected,
    reconnecting,
    error,
    camTrack,
    facing,
    switchCamera,
    micOn,
    toggleMic,
    startAudio,
  };
}
