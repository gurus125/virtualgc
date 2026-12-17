"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { HostNav } from "@/components/host/HostNav";

type Settings = {
  sessionMaxMinutes: number; reservationSeconds: number; requireApproval: boolean; placeholderImageUrl: string | null;
  defaultResolution: "480p" | "720p" | "1080p"; defaultFps: 15 | 24 | 30; registrationCode: string; requirePortrait: boolean;
};

export default function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null);
  const [obsToken, setObsToken] = useState("");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [mirror, setMirror] = useState(false);
  const [size, setSize] = useState("1280x720");

  useEffect(() => {
    api<Settings>("/host/settings").then(setS);
    api<{ obsToken: string }>("/host/me").then((m) => setObsToken(m.obsToken));
  }, []);

  if (!s) return (<><HostNav /><p className="p-6 text-white/50">Loading…</p></>);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const [w, h] = size.split("x");
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const obsUrl = `${origin}/host/obs-feed?token=${obsToken}${size !== "1280x720" ? `&w=${w}&h=${h}` : ""}${mirror ? "&mirror=1" : ""}`;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setS(await api<Settings>("/host/settings", { ...s, placeholderImageUrl: s.placeholderImageUrl || null }));
      setMsg({ text: "Saved", ok: true });
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : String(err), ok: false });
    }
    setTimeout(() => setMsg(null), 4000);
  };

  return (
    <>
      <HostNav />
      <main className="mx-auto max-w-3xl space-y-6 p-4">
        <form className="card space-y-4" onSubmit={save}>
          <h1 className="text-xl font-bold">Settings</h1>
          <div className="grid gap-4 sm:grid-cols-2">
            <label><span className="label">Session length (minutes)</span>
              <input className="input" type="number" min={1} max={180} required value={s.sessionMaxMinutes} onChange={(e) => set("sessionMaxMinutes", Number(e.target.value))} name="sessionMaxMinutes" /></label>
            <label><span className="label">Time to tap “I’m ready” (seconds)</span>
              <input className="input" type="number" min={10} max={600} required value={s.reservationSeconds} onChange={(e) => set("reservationSeconds", Number(e.target.value))} name="reservationSeconds" /></label>
            <label><span className="label">Registration code (staff enter this on the form)</span>
              <input className="input font-mono uppercase" maxLength={64} value={s.registrationCode} onChange={(e) => set("registrationCode", e.target.value)} placeholder="Empty = registration closed" name="registrationCode" /></label>
            <label><span className="label">OBS placeholder image URL (when nobody is live)</span>
              <input className="input" type="url" value={s.placeholderImageUrl ?? ""} onChange={(e) => set("placeholderImageUrl", e.target.value)} placeholder="Optional. Black if empty" /></label>
            <label><span className="label">Default share resolution</span>
              <select className="input" value={s.defaultResolution} onChange={(e) => set("defaultResolution", e.target.value as Settings["defaultResolution"])}>
                <option>480p</option><option>720p</option><option>1080p</option></select></label>
            <label><span className="label">Default share frame rate</span>
              <select className="input" value={s.defaultFps} onChange={(e) => set("defaultFps", Number(e.target.value) as Settings["defaultFps"])}>
                <option value={15}>15</option><option value={24}>24</option><option value={30}>30</option></select></label>
          </div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={s.requireApproval} onChange={(e) => set("requireApproval", e.target.checked)} /> New registrations need my approval before they can join</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={s.requirePortrait} onChange={(e) => set("requirePortrait", e.target.checked)} /> Ask candidates to hold the phone upright (portrait)</label>
          <p className="text-xs text-white/40">Session length and ready-time changes apply to the next candidate.</p>
          <div className="flex items-center gap-3">
            <button className="btn btn-primary" data-testid="save-settings">Save settings</button>
            {msg && <span className={msg.ok ? "text-emerald-400" : "text-rose-400"}>{msg.text}</span>}
          </div>
        </form>

        <section className="card space-y-3">
          <h2 className="text-lg font-bold">OBS virtual webcam</h2>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} /> Mirror image</label>
            <label className="flex items-center gap-2">Size
              <select className="input py-1" value={size} onChange={(e) => setSize(e.target.value)}>
                <option value="640x480">640×480</option><option value="1280x720">1280×720</option><option value="1920x1080">1920×1080</option>
              </select></label>
          </div>
          <div className="flex gap-2">
            <input className="input font-mono text-xs" readOnly value={obsUrl} onFocus={(e) => e.target.select()} data-testid="obs-url" />
            <button className="btn btn-ghost" type="button" onClick={() => navigator.clipboard.writeText(obsUrl)}>Copy</button>
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-white/70">
            <li>OBS → Sources → <b>+</b> → <b>Browser</b> → paste the URL. Width <b>{w}</b>, height <b>{h}</b>.</li>
            <li>Untick <b>Control audio via OBS</b>. Untick <b>Shutdown source when not visible</b>.</li>
            <li>Make the source fill the canvas (right-click → Transform → Fit to screen).</li>
            <li>Click <b>Start Virtual Camera</b>, then choose <b>OBS Virtual Camera</b> as the webcam in the game.</li>
          </ol>
          <button
            className="btn btn-danger"
            type="button"
            onClick={async () => {
              if (!confirm("Create a new OBS URL? The old URL stops working immediately, so you must paste the new one into OBS.")) return;
              setObsToken((await api<{ obsToken: string }>("/host/regenerate-obs-token", {})).obsToken);
            }}
          >
            Regenerate secret URL
          </button>
        </section>
      </main>
    </>
  );
}
