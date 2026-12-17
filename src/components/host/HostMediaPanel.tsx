"use client";
import { useEffect, useState } from "react";
import { Track } from "livekit-client";
import { isCandidateIdentity } from "@/lib/livekit";
import { AudioTrack, VideoTrack } from "@/components/media/VideoTrack";
import { useRoomSnapshot } from "@/components/media/useRoomTracks";
import type { ShareSettings, useHostRoom } from "./useHostRoom";

type HostRoom = ReturnType<typeof useHostRoom>;

/** Screen-share control, microphone (open mic or push-to-talk) and the candidate monitor. */
export function HostMediaPanel({ host, defaults }: { host: HostRoom; defaults?: Partial<ShareSettings> }) {
  const snap = useRoomSnapshot(host.room);
  const [share, setShare] = useState<ShareSettings>({ resolution: defaults?.resolution ?? "720p", fps: defaults?.fps ?? 30 });
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [micId, setMicId] = useState<string>("");
  const [ptt, setPtt] = useState(false);
  const [pttDown, setPttDown] = useState(false);
  const [volume, setVolume] = useState(1);

  const camTrack = snap.find(isCandidateIdentity, Track.Source.Camera);
  const micTrack = snap.find(isCandidateIdentity, Track.Source.Microphone);
  const candidateSpeaking = snap.speaking(isCandidateIdentity);

  useEffect(() => {
    if (defaults?.resolution || defaults?.fps) setShare((s) => ({ resolution: defaults.resolution ?? s.resolution, fps: defaults.fps ?? s.fps }));
  }, [defaults?.resolution, defaults?.fps]);

  useEffect(() => {
    const load = () =>
      navigator.mediaDevices?.enumerateDevices().then((d) => setMics(d.filter((x) => x.kind === "audioinput"))).catch(() => {});
    load();
    navigator.mediaDevices?.addEventListener("devicechange", load);
    return () => navigator.mediaDevices?.removeEventListener("devicechange", load);
  }, [host.micOn]);

  // Push-to-talk: hold Space (when not typing in a field). FR-V3
  useEffect(() => {
    if (!ptt || !host.room) return;
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      return t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable;
    };
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || typing(e)) return;
      e.preventDefault();
      setPttDown(true);
      host.setMic(true, micId || undefined);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || typing(e)) return;
      e.preventDefault();
      setPttDown(false);
      host.setMic(false);
    };
    const blur = () => {
      setPttDown(false);
      host.setMic(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    host.setMic(false);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ptt, host.room]);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* Screen share (FR-H1, FR-H2) */}
      <section className="card space-y-3" data-testid="share-panel">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Game screen</h2>
          <span className={`flex items-center gap-2 text-sm ${host.sharing ? "text-emerald-400" : "text-white/50"}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${host.sharing ? "bg-emerald-400 animate-pulse" : "bg-white/30"}`} />
            {host.sharing ? "Sharing" : "Not sharing"}
          </span>
        </div>
        {host.shareStoppedUnexpectedly && (
          <div className="rounded-lg border border-rose-500 bg-rose-500/15 p-3 text-rose-200" role="alert">
            <p className="font-semibold">Screen sharing stopped. Candidates cannot see the game.</p>
            <button className="btn btn-danger mt-2" onClick={() => host.startShare(share)}>Restart sharing</button>
          </div>
        )}
        <div className="aspect-video overflow-hidden rounded-lg bg-black">
          {host.screenTrack ? <VideoTrack track={host.screenTrack} className="h-full w-full" /> : (
            <div className="flex h-full items-center justify-center text-sm text-white/40">Preview appears here</div>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="label">Resolution</span>
            <select className="input" value={share.resolution} onChange={(e) => setShare({ ...share, resolution: e.target.value as ShareSettings["resolution"] })}>
              <option value="480p">480p</option><option value="720p">720p</option><option value="1080p">1080p</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="label">Frame rate</span>
            <select className="input" value={share.fps} onChange={(e) => setShare({ ...share, fps: Number(e.target.value) as ShareSettings["fps"] })}>
              <option value={15}>15 fps</option><option value={24}>24 fps</option><option value={30}>30 fps</option>
            </select>
          </label>
          <button className="btn btn-primary" disabled={!host.connected} onClick={() => host.startShare(share)} data-testid="share-btn">
            {host.sharing ? "Change / re-share" : "Share game screen"}
          </button>
          {host.sharing && <button className="btn btn-ghost" onClick={host.stopShare}>Stop</button>}
        </div>
        <p className="text-xs text-white/50">
          Tip: run the game in <b>windowed</b> or <b>borderless</b> mode. Exclusive full-screen games show as a black screen.
          Lower the resolution or frame rate if candidates see lag.
        </p>
      </section>

      {/* Candidate monitor + audio */}
      <section className="card space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Candidate camera</h2>
          {candidateSpeaking && <span className="text-sm text-emerald-400">🎙 speaking</span>}
        </div>
        <div className="aspect-video overflow-hidden rounded-lg bg-black" data-testid="candidate-monitor" data-live={camTrack ? "1" : "0"}>
          {camTrack ? <VideoTrack track={camTrack} className="h-full w-full" /> : (
            <div className="flex h-full items-center justify-center text-sm text-white/40">No candidate camera</div>
          )}
        </div>
        <AudioTrack track={micTrack} volume={volume} />
        {!snap.canPlayAudio && (
          <button className="btn btn-ghost w-full" onClick={() => host.room?.startAudio()}>Click to enable candidate audio</button>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            <span className="label">Candidate volume</span>
            <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="w-full" />
          </label>
          <label className="text-sm">
            <span className="label">Microphone</span>
            <select className="input" value={micId} onChange={(e) => { setMicId(e.target.value); if (host.micOn) host.switchMic(e.target.value); }}>
              <option value="">Default</option>
              {mics.filter((m) => m.deviceId && m.deviceId !== "default").map((m) => (
                <option key={m.deviceId} value={m.deviceId}>{m.label || "Microphone"}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!ptt ? (
            <button className={`btn ${host.micOn ? "btn-primary" : "btn-ghost"}`} disabled={!host.connected} onClick={() => host.setMic(!host.micOn, micId || undefined)} data-testid="mic-btn">
              {host.micOn ? "🎙 Mic on" : "🔇 Mic off"}
            </button>
          ) : (
            <span className={`rounded-lg px-3 py-2 text-sm ${pttDown ? "bg-emerald-500 text-black" : "bg-white/10"}`}>
              {pttDown ? "🎙 Talking…" : "Hold Space to talk"}
            </span>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={ptt} onChange={(e) => setPtt(e.target.checked)} /> Push-to-talk
          </label>
        </div>
        <p className="text-xs text-amber-300/80">🎧 Use headphones, so the candidate&apos;s voice doesn&apos;t reach the game or loop back.</p>
      </section>
      {host.error && <p className="text-sm text-rose-400 lg:col-span-2">{host.error}</p>}
    </div>
  );
}
