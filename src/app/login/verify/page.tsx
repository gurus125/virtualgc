"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";

// The link needs one tap: email scanners that pre-open links can't use it up.
function Verify() {
  const token = useSearchParams().get("token") ?? "";
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-bold">Welcome back</h1>
      {error ? (
        <>
          <p className="text-rose-400" role="alert">{error}</p>
          <Link href="/login" className="btn btn-ghost">Request a new link</Link>
        </>
      ) : (
        <button
          className="btn btn-primary py-4 text-xl"
          disabled={busy || !token}
          data-testid="verify-btn"
          onClick={async () => {
            setBusy(true);
            try {
              await api("/auth/verify", { token });
              router.replace("/lobby");
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
              setBusy(false);
            }
          }}
        >
          Continue to the game
        </button>
      )}
    </main>
  );
}

export default function VerifyPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}
