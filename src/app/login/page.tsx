"use client";
import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-bold">Log in</h1>
      {sent ? (
        <div className="card space-y-2" data-testid="link-sent">
          <p>If <b>{email}</b> is registered, a login link is on its way. It is valid for 15 minutes.</p>
          <p className="text-sm text-white/50">Open the link on the phone you will play with.</p>
          <button className="text-sm underline" onClick={() => setSent(false)}>Use a different email</button>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await api("/auth/request-link", { email });
              setSent(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="block">
            <span className="label">Email you registered with</span>
            <input className="input" type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} name="email" />
          </label>
          {error && <p className="text-sm text-rose-400">{error}</p>}
          <button className="btn btn-primary w-full py-3 text-lg" disabled={busy}>Email me a login link</button>
        </form>
      )}
      <p className="text-center text-sm text-white/50">New here? <Link href="/register" className="underline">Register</Link></p>
    </main>
  );
}
