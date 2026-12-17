"use client";
import { useHostRoom } from "@/components/host/useHostRoom";
import { HostMediaPanel } from "@/components/host/HostMediaPanel";

// Phase 1 proof-of-concept host page.
export default function HostPage() {
  const host = useHostRoom(async () => {
    const r = await fetch("/api/livekit/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: "host" }) });
    return r.json();
  });
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6">
      <h1 className="text-2xl font-bold">Host (proof of concept)</h1>
      <p className="text-sm text-white/60">{host.connected ? "Connected to LiveKit" : "Connecting…"}</p>
      <HostMediaPanel host={host} />
    </main>
  );
}
