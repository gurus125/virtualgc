"use client";
import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";

export default function RegisterPage() {
  const [form, setForm] = useState({ name: "", email: "", phone: "", code: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ displayId: string } | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  if (done)
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6 text-center" data-testid="registered">
        <h1 className="text-2xl font-bold">Check your email</h1>
        <p className="text-white/70">Your player ID is</p>
        <p className="font-mono text-4xl font-black">{done.displayId}</p>
        <p className="text-white/70">We sent a login link to <b>{form.email}</b>. Open it on this phone to continue.</p>
        <p className="text-sm text-white/40">No email? Check spam, or <Link href="/login" className="underline">request a new link</Link>.</p>
      </main>
    );

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-bold">Register</h1>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            setDone(await api<{ displayId: string }>("/candidates/register", { ...form, phone: form.phone || undefined }));
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="block">
          <span className="label">Full name</span>
          <input className="input" required minLength={2} maxLength={80} autoComplete="name" value={form.name} onChange={set("name")} name="name" />
        </label>
        <label className="block">
          <span className="label">Email</span>
          <input className="input" type="email" required autoComplete="email" inputMode="email" value={form.email} onChange={set("email")} name="email" />
        </label>
        <label className="block">
          <span className="label">Phone (optional)</span>
          <input className="input" type="tel" autoComplete="tel" inputMode="tel" value={form.phone} onChange={set("phone")} name="phone" />
        </label>
        <label className="block">
          <span className="label">Registration code (entered by game staff)</span>
          <input className="input font-mono uppercase tracking-widest" required autoComplete="off" autoCapitalize="characters" value={form.code} onChange={set("code")} name="code" />
        </label>
        {error && <p className="text-sm text-rose-400" role="alert">{error}</p>}
        <button className="btn btn-primary w-full py-3 text-lg" disabled={busy}>{busy ? "Registering…" : "Register"}</button>
      </form>
      <p className="text-center text-sm text-white/50">Already registered? <Link href="/login" className="underline">Log in</Link></p>
    </main>
  );
}
