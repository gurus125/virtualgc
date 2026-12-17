"use client";
import { useEffect, useState } from "react";
import { RoomEvent, Track } from "livekit-client";
import { isCandidateIdentity, newRoom, type TokenResponse } from "@/lib/livekit";
import { VideoTrack } from "@/components/media/VideoTrack";
import { useRoomSnapshot } from "@/components/media/useRoomTracks";

/**
 * Clean full-frame candidate camera for OBS Browser Source (FR-O1..O6).
 * No UI, no audio, switches automatically when the active candidate changes.
 */
export function ObsFeed({ token, width, height, mirror, placeholder }: {
  token: string;
  width: number;
  height: number;
  mirror: boolean;
  placeholder?: string | null;
}) {
  const [room] = useState(() => newRoom({ adaptiveStream: false }));
  const [failed, setFailed] = useState<string | null>(null);
  const [serverPlaceholder, setServerPlaceholder] = useState<string | null>(null);
  const snap = useRoomSnapshot(room);

  useEffect(() => {
    let stop = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = async () => {
      try {
        const res = await fetch("/api/obs/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
        if (!res.ok) throw new Error(res.status === 401 ? "Invalid OBS token" : `HTTP ${res.status}`);
        const t: TokenResponse & { placeholderImageUrl: string | null } = await res.json();
        setServerPlaceholder(t.placeholderImageUrl);
        if (stop) return;
        await room.connect(t.url, t.token, { autoSubscribe: false });
        setFailed(null);
        const sync = () => {
          for (const p of room.remoteParticipants.values())
            for (const pub of p.trackPublications.values()) {
              const want = isCandidateIdentity(p.identity) && pub.source === Track.Source.Camera;
              if (want !== pub.isSubscribed) pub.setSubscribed(want);
            }
        };
        room.on(RoomEvent.TrackPublished, sync).on(RoomEvent.ParticipantConnected, sync);
        sync();
      } catch (e) {
        setFailed(e instanceof Error ? e.message : String(e));
        if (!stop) retry = setTimeout(connect, 5000);
      }
    };
    room.on(RoomEvent.Disconnected, () => {
      if (!stop) retry = setTimeout(connect, 3000);
    });
    connect();
    return () => {
      stop = true;
      clearTimeout(retry);
      room.disconnect();
    };
  }, [room, token]);

  const cam = snap.find(isCandidateIdentity, Track.Source.Camera);
  const ph = placeholder || serverPlaceholder;
  return (
    <div style={{ width, height, background: "#000", overflow: "hidden", position: "relative" }} data-testid="obs-feed" data-live={cam ? "1" : "0"}>
      {cam ? (
        <VideoTrack track={cam} mirror={mirror} fit="cover" className="block h-full w-full" />
      ) : ph ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={ph} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      ) : null}
      {failed && !cam && (
        <div style={{ position: "absolute", bottom: 4, left: 6, fontSize: 10, color: "#444", fontFamily: "monospace" }}>{failed}</div>
      )}
    </div>
  );
}
