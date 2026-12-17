"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";

export default function HostLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-bold">Host login</h1>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api("/auth/host-login", { email, password });
            router.replace("/host");
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
            setBusy(false);
          }
        }}
      >
        <input className="input" type="email" placeholder="Email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} name="email" />
        <input className="input" type="password" placeholder="Password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} name="password" />
        {error && <p className="text-sm text-rose-400" role="alert">{error}</p>}
        <button className="btn btn-primary w-full" disabled={busy}>Log in</button>
      </form>
    </main>
  );
}
