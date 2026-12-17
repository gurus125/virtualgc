"use client";
import { useEffect, useState } from "react";
import { platform, type PermResult } from "@/lib/permissions";

/** Explains how to fix a blocked camera/microphone, per platform. */
export function PermissionHelp({ result }: { result: Extract<PermResult, { ok: false }> }) {
  const [p, setP] = useState<"ios" | "android" | "other">("other");
  useEffect(() => setP(platform()), []);
  return (
    <div className="rounded-lg border border-rose-500/60 bg-rose-500/10 p-4 text-left text-sm" role="alert">
      <p className="mb-2 font-semibold text-rose-200">{result.message}</p>
      {result.kind === "denied" && p === "ios" && (
        <ol className="list-decimal space-y-1 pl-5 text-white/80">
          <li>Tap <b>aA</b> in the Safari address bar, then <b>Website Settings</b>.</li>
          <li>Set <b>Camera</b> and <b>Microphone</b> to <b>Allow</b>.</li>
          <li>If that is missing: open <b>Settings → Safari → Camera / Microphone</b> and choose <b>Ask</b> or <b>Allow</b>.</li>
          <li>Come back and tap <b>I&apos;m ready</b> again.</li>
        </ol>
      )}
      {result.kind === "denied" && p === "android" && (
        <ol className="list-decimal space-y-1 pl-5 text-white/80">
          <li>Tap the <b>settings icon</b> left of the address bar in Chrome.</li>
          <li>Tap <b>Permissions</b> and turn on <b>Camera</b> and <b>Microphone</b>.</li>
          <li>If still blocked: phone <b>Settings → Apps → Chrome → Permissions</b>.</li>
          <li>Come back and tap <b>I&apos;m ready</b> again.</li>
        </ol>
      )}
      {result.kind === "denied" && p === "other" && <p className="text-white/80">Allow camera and microphone in your browser&apos;s site settings (the icon next to the address), then try again.</p>}
      {result.kind === "insecure" && <p className="text-white/80">Ask the game staff for the correct https:// link.</p>}
    </div>
  );
}
