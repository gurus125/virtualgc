import { AccessToken, RoomServiceClient, TrackSource, type VideoGrant } from "livekit-server-sdk";
import { config } from "./config";
import { log } from "./log";

/** Participant identities. Fixed names let publishers restrict who may subscribe to their tracks. */
export const Identity = {
  host: "host",
  obs: "obs-feed",
  candidate: (candidateId: string) => `cand-${candidateId}`,
  spectator: (candidateId: string) => `spec-${candidateId}`,
};

export type TokenRole = "host" | "obs" | "candidate" | "spectator";

const TTL = "10m"; // Only needed to join; LiveKit keeps an established connection alive after expiry.

export async function mintToken(role: TokenRole, opts: { candidateId?: string; name?: string } = {}) {
  const room = config.livekit.room;
  let identity: string;
  const grant: VideoGrant = {
    room,
    roomJoin: true,
    canSubscribe: true,
    canPublishData: false,
  };
  switch (role) {
    case "host":
      identity = Identity.host;
      Object.assign(grant, {
        canPublish: true,
        canPublishSources: [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO, TrackSource.MICROPHONE],
        roomAdmin: true,
      });
      break;
    case "obs":
      identity = Identity.obs;
      Object.assign(grant, { canPublish: false, hidden: true });
      break;
    case "candidate":
      if (!opts.candidateId) throw new Error("candidateId required");
      identity = Identity.candidate(opts.candidateId);
      Object.assign(grant, {
        canPublish: true,
        canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE],
      });
      break;
    case "spectator":
      if (!opts.candidateId) throw new Error("candidateId required");
      identity = Identity.spectator(opts.candidateId);
      Object.assign(grant, { canPublish: false, hidden: true });
      break;
  }
  const at = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, {
    identity,
    name: opts.name ?? identity,
    ttl: TTL,
  });
  at.addGrant(grant);
  return { token: await at.toJwt(), url: config.livekit.url, room, identity };
}

let roomService: RoomServiceClient | null = null;
function rooms() {
  roomService ??= new RoomServiceClient(config.livekit.apiUrl, config.livekit.apiKey, config.livekit.apiSecret);
  return roomService;
}

/** Disconnect a participant from the room (used when a candidate's session ends: server-side enforcement). */
export async function removeParticipant(identity: string) {
  try {
    await rooms().removeParticipant(config.livekit.room, identity);
    log.info("livekit.participant_removed", { identity });
  } catch (err) {
    // Not in the room (already left) is the normal case.
    const msg = err instanceof Error ? err.message : String(err);
    if (!/not found|does not exist|404/i.test(msg)) log.warn("livekit.remove_failed", { identity, err: msg });
  }
}
