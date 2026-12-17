"use client";
import { useEffect, useReducer } from "react";
import {
  ConnectionQuality,
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type Participant,
  type RemoteTrackPublication,
} from "livekit-client";

export type TrackRef = { identity: string; source: Track.Source; track: Track };

/**
 * Re-renders whenever anything relevant in the room changes and returns
 * a flat snapshot of subscribed remote tracks plus room status.
 */
export function useRoomSnapshot(room: Room | null) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!room) return;
    const events = [
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.ConnectionStateChanged,
      RoomEvent.ConnectionQualityChanged,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.AudioPlaybackStatusChanged,
      RoomEvent.TrackPublished,
    ] as const;
    events.forEach((e) => room.on(e, bump));
    return () => {
      events.forEach((e) => room.off(e, bump));
    };
  }, [room]);

  const remote: TrackRef[] = [];
  if (room) {
    for (const p of room.remoteParticipants.values()) {
      for (const pub of p.trackPublications.values() as IterableIterator<RemoteTrackPublication>) {
        if (pub.track && pub.isSubscribed && !pub.isMuted) remote.push({ identity: p.identity, source: pub.source, track: pub.track });
      }
    }
  }
  const find = (pred: (identity: string) => boolean, source: Track.Source) =>
    remote.find((t) => pred(t.identity) && t.source === source)?.track ?? null;
  const speaking = (pred: (identity: string) => boolean) =>
    (room?.activeSpeakers ?? []).some((p: Participant) => pred(p.identity));

  return {
    state: room?.state ?? ConnectionState.Disconnected,
    quality: room?.localParticipant.connectionQuality ?? ConnectionQuality.Unknown,
    canPlayAudio: room?.canPlaybackAudio ?? true,
    remote,
    find,
    speaking,
  };
}
