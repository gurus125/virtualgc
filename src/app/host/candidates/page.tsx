"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { HostNav } from "@/components/host/HostNav";

type Row = { id: string; displayId: string; name: string; email: string | null; phone: string | null; status: "ACTIVE" | "BANNED" | "PENDING_APPROVAL"; createdAt: string; _count: { sessions: number } };

const BADGE = { ACTIVE: "bg-emerald-500/20 text-emerald-300", BANNED: "bg-rose-500/20 text-rose-300", PENDING_APPROVAL: "bg-amber-500/20 text-amber-300" };

export default function CandidatesPage() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await api<{ candidates: Row[] }>(`/host/candidates?q=${encodeURIComponent(q)}`)).candidates);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [q]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const act = async (path: string, candidateId: string, ask?: string) => {
    if (ask && !confirm(ask)) return;
    try {
      await api(path, { candidateId });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <HostNav />
      <main className="mx-auto max-w-7xl space-y-4 p-4">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold">Candidates</h1>
          <input className="input max-w-xs" placeholder="Search name, email, phone, ID…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {error && <p className="text-sm text-rose-400">{error}</p>}
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="text-left text-white/50">
              <tr className="border-b border-white/10">
                <th className="p-3">ID</th><th className="p-3">Name</th><th className="p-3">Email</th><th className="p-3">Phone</th><th className="p-3">Status</th><th className="p-3">Sessions</th><th className="p-3">Registered</th><th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-white/5" data-testid="candidate-row">
                  <td className="p-3 font-mono">{r.displayId}</td>
                  <td className="p-3">{r.name}</td>
                  <td className="p-3 text-white/70">{r.email}</td>
                  <td className="p-3 text-white/70">{r.phone}</td>
                  <td className="p-3"><span className={`rounded px-2 py-0.5 text-xs ${BADGE[r.status]}`}>{r.status.replace("_", " ").toLowerCase()}</span></td>
                  <td className="p-3"><Link className="underline" href={`/host/history?candidateId=${r.id}`}>{r._count.sessions}</Link></td>
                  <td className="p-3 text-white/50">{new Date(r.createdAt).toLocaleDateString()}</td>
                  <td className="space-x-2 whitespace-nowrap p-3 text-right">
                    {r.status === "PENDING_APPROVAL" && <button className="btn btn-primary px-2 py-1 text-xs" onClick={() => act("/host/approve", r.id)}>Approve</button>}
                    {r.status === "BANNED" ? (
                      <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => act("/host/unban", r.id)}>Unban</button>
                    ) : (
                      <button className="btn btn-danger px-2 py-1 text-xs" onClick={() => act("/host/ban", r.id, `Ban ${r.name}?`)}>Ban</button>
                    )}
                    <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => act("/host/delete-candidate", r.id, `Delete ${r.name} and all their session history? This cannot be undone.`)}>Delete</button>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={8} className="p-6 text-center text-white/40">No candidates found.</td></tr>}
            </tbody>
          </table>
        </div>
      </main>
    </>
  );
}
