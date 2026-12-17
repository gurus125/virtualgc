"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ConnectionState,
  LocalTrackPublication,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  type ScreenShareCaptureOptions,
} from "livekit-client";
import { MIC_CONSTRAINTS, newRoom, type TokenResponse } from "@/lib/livekit";

export type ShareSettings = { resolution: "480p" | "720p" | "1080p"; fps: 15 | 24 | 30 };

const RES = {
  "480p": { width: 854, height: 480, bitrate: 1_200_000 },
  "720p": { width: 1280, height: 720, bitrate: 2_500_000 },
  "1080p": { width: 1920, height: 1080, bitrate: 4_000_000 },
} as const;

/**
 * Host's single long-lived LiveKit connection. The screen share stays published
 * across candidates (FR-H1): new candidates simply subscribe to it.
 */
export function useHostRoom(fetchToken: () => Promise<TokenResponse>) {
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareStoppedUnexpectedly, setShareStopped] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [screenTrack, setScreenTrack] = useState<Track | null>(null);
  const stoppingRef = useRef(false);
  const fetchRef = useRef(fetchToken);
  fetchRef.current = fetchToken;

  useEffect(() => {
    const r = newRoom({ adaptiveStream: false });
    let cancelled = false;
    const onUnpub = (pub: LocalTrackPublication) => {
      if (pub.source === Track.Source.ScreenShare) {
        setSharing(false);
        setScreenTrack(null);
        // Browser "Stop sharing" button or window closed -> prominent warning (FR-H2)
        if (!stoppingRef.current) setShareStopped(true);
        stoppingRef.current = false;
      }
      if (pub.source === Track.Source.Microphone) setMicOn(false);
    };
    const onPub = (pub: LocalTrackPublication) => {
      if (pub.source === Track.Source.ScreenShare) {
        setSharing(true);
        setScreenTrack(pub.track ?? null);
        setShareStopped(false);
      }
    };
    r.on(RoomEvent.LocalTrackUnpublished, onUnpub);
    r.on(RoomEvent.LocalTrackPublished, onPub);
    (async () => {
      try {
        const t = await fetchRef.current();
        if (cancelled) return;
        await r.connect(t.url, t.token);
        if (cancelled) return r.disconnect();
        setRoom(r);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      r.off(RoomEvent.LocalTrackUnpublished, onUnpub);
      r.off(RoomEvent.LocalTrackPublished, onPub);
      r.disconnect();
    };
  }, []);

  const startShare = useCallback(
    async (s: ShareSettings) => {
      if (!room) return;
      setError(null);
      const res = RES[s.resolution];
      const capture: ScreenShareCaptureOptions = {
        audio: false,
        resolution: { width: res.width, height: res.height, frameRate: s.fps },
        contentHint: "motion",
        selfBrowserSurface: "exclude",
        surfaceSwitching: "include",
      };
      try {
        if (sharing) {
          stoppingRef.current = true;
          await room.localParticipant.setScreenShareEnabled(false);
        }
        await room.localParticipant.setScreenShareEnabled(true, capture, {
          screenShareEncoding: { maxBitrate: res.bitrate, maxFramerate: s.fps },
          videoCodec: "vp8",
          simulcast: false,
          degradationPreference: "maintain-framerate",
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!/Permission denied|NotAllowed/i.test(msg)) setError(msg);
      }
    },
    [room, sharing],
  );

  const stopShare = useCallback(async () => {
    if (!room) return;
    stoppingRef.current = true;
    await room.localParticipant.setScreenShareEnabled(false);
  }, [room]);

  const setMic = useCallback(
    async (on: boolean, deviceId?: string) => {
      if (!room) return;
      try {
        await room.localParticipant.setMicrophoneEnabled(on, { ...MIC_CONSTRAINTS, deviceId });
        setMicOn(on);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [room],
  );

  const switchMic = useCallback(
    async (deviceId: string) => {
      if (!room) return;
      await room.switchActiveDevice("audioinput", deviceId);
    },
    [room],
  );

  return {
    room,
    connected: room?.state === ConnectionState.Connected,
    error,
    sharing,
    screenTrack,
    shareStoppedUnexpectedly,
    dismissShareWarning: () => setShareStopped(false),
    startShare,
    stopShare,
    micOn,
    setMic,
    switchMic,
  };
}

export { VideoPresets };
