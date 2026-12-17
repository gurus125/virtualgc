"use client";
import { Room, RoomEvent, Track, type RemoteTrack, type RoomOptions } from "livekit-client";

export type TokenResponse = { token: string; url: string; room: string; identity: string };

export const MIC_CONSTRAINTS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

export function newRoom(opts: RoomOptions = {}) {
  return new Room({ adaptiveStream: true, dynacast: true, ...opts });
}

export const isCandidateIdentity = (id: string) => id.startsWith("cand-");
export const isHostIdentity = (id: string) => id === "host";

export { Room, RoomEvent, Track };
export type { RemoteTrack };
