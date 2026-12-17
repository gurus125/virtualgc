"use client";
import { ConnectionQuality, Track } from "livekit-client";
import { isHostIdentity } from "@/lib/livekit";
import { AudioTrack, VideoTrack } from "@/components/media/VideoTrack";
import { useRoomSnapshot } from "@/components/media/useRoomTracks";
import type { useCandidateRoom } from "./useCandidateRoom";

type CandRoom = ReturnType<typeof useCandidateRoom>;

const QUALITY: Record<string, { label: string; color: string }> = {
  [ConnectionQuality.Excellent]: { label: "Excellent", color: "bg-emerald-400" },
  [ConnectionQuality.Good]: { label: "Good", color: "bg-lime-400" },
  [ConnectionQuality.Poor]: { label: "Poor", color: "bg-amber-400" },
  [ConnectionQuality.Lost]: { label: "Lost", color: "bg-rose-500" },
  [ConnectionQuality.Unknown]: { label: "…", color: "bg-white/30" },
};

/** Live session layout for the phone (section 5.3). */
export function CandidateStage({
  cand,
  banner,
  timer,
  timerWarn,
}: {
  cand: CandRoom;
  banner?: string | null;
  timer?: string | null;
  timerWarn?: boolean;
}) {
  const snap = useRoomSnapshot(cand.room);
  const screen = snap.find(isHostIdentity, Track.Source.ScreenShare);
  const hostMic = snap.find(isHostIdentity, Track.Source.Microphone);
  const hostSpeaking = snap.speaking(isHostIdentity);
  const q = QUALITY[snap.quality] ?? QUALITY[ConnectionQuality.Unknown];

  return (
    <div className="flex h-dvh flex-col bg-black" data-testid="candidate-stage">
      {/* Live game screen, as large as possible */}
      <div className="relative min-h-0 flex-1">
        {screen ? (
          <VideoTrack track={screen} className="h-full w-full" fit="contain" />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-center text-white/50" data-testid="waiting-screen">
            Waiting for the host to share the game screen…
          </div>
        )}
        {screen && <span data-testid="game-visible" className="hidden" />}
        {banner && (
          <div className="absolute inset-x-3 top-3 rounded-xl bg-amber-400 px-4 py-3 text-center text-xl font-bold text-black shadow-lg" data-testid="banner">
            {banner}
          </div>
        )}
        {cand.reconnecting && (
          <div className="absolute inset-x-3 bottom-3 rounded-lg bg-rose-600/90 px-3 py-2 text-center text-sm">Connection lost. Reconnecting…</div>
        )}
        {/* Self preview, mirrored */}
        {cand.camTrack && (
          <div className="absolute bottom-3 right-3 w-28 overflow-hidden rounded-lg border border-white/30 bg-black shadow-xl sm:w-40">
            <VideoTrack track={cand.camTrack} mirror={cand.facing === "user"} fit="cover" className="aspect-[3/4] w-full" />
          </div>
        )}
      </div>
      <AudioTrack track={hostMic} />
      {/* Status strip */}
      <div className="flex items-center gap-3 border-t border-white/10 bg-[#0b0d12] px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-sm">
        {timer && <span className={`font-mono tabular-nums ${timerWarn ? "text-amber-400" : ""}`} data-testid="timer">{timer}</span>}
        <span className="flex items-center gap-1.5 text-white/70"><span className={`h-2 w-2 rounded-full ${q.color}`} />{q.label}</span>
        <span className={`transition ${hostSpeaking ? "text-emerald-400" : "text-white/30"}`}>🔊 Host{hostSpeaking ? " speaking" : ""}</span>
        <div className="ml-auto flex gap-2">
          {!snap.canPlayAudio && <button className="btn btn-primary px-3 py-1" onClick={cand.startAudio}>Tap for sound</button>}
          {cand.camTrack && <button className="btn btn-ghost px-3 py-1" onClick={cand.switchCamera} aria-label="Switch camera">🔄</button>}
          {cand.camTrack && (
            <button className={`btn px-3 py-1 ${cand.micOn ? "btn-ghost" : "btn-danger"}`} onClick={cand.toggleMic} data-testid="cand-mute">
              {cand.micOn ? "🎙" : "🔇"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
