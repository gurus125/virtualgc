"use client";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { HostNav } from "@/components/host/HostNav";

type Row = {
  id: string; candidateId: string; displayId: string; name: string; email: string | null; phone: string | null;
  startedAt: string; endedAt: string | null; durationSeconds: number | null; endReason: string | null; hostNote: string | null; score: number | null;
};
const REASONS = ["COMPLETED", "TIMEOUT", "KICKED", "SKIPPED", "DISCONNECTED", "NO_SHOW"];
const REASON_COLOR: Record<string, string> = {
  COMPLETED: "text-emerald-300", TIMEOUT: "text-sky-300", KICKED: "text-rose-300", SKIPPED: "text-white/60", DISCONNECTED: "text-amber-300", NO_SHOW: "text-white/40",
};
const dur = (s: number | null) => (s === null ? "In progress" : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`);

function EditableRow({ row, onSaved }: { row: Row; onSaved: (r: Row) => void }) {
  const [note, setNote] = useState(row.hostNote ?? "");
  const [score, setScore] = useState(row.score === null ? "" : String(row.score));
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const dirty = note !== (row.hostNote ?? "") || score !== (row.score === null ? "" : String(row.score));
  const save = async () => {
    setState("saving");
    try {
      const r = await api<Row>(`/host/history/${row.id}`, { hostNote: note.trim() || null, score: score === "" ? null : Math.round(Number(score)) });
      onSaved(r);
      setState("saved");
    } catch {
      setState("error");
    }
  };
  return (
    <tr className="border-b border-white/5 align-top" data-testid="history-row">
      <td className="p-2 whitespace-nowrap text-white/70">{new Date(row.startedAt).toLocaleString()}</td>
      <td className="p-2"><b>{row.name}</b> <span className="font-mono text-xs text-white/50">{row.displayId}</span></td>
      <td className="p-2 whitespace-nowrap font-mono" data-testid="history-duration">{dur(row.durationSeconds)}</td>
      <td className={`p-2 text-xs font-semibold ${REASON_COLOR[row.endReason ?? ""] ?? ""}`} data-testid="history-reason">{row.endReason ?? "LIVE"}</td>
      <td className="p-2"><input className="input w-20 py-1" inputMode="numeric" type="number" value={score} onChange={(e) => { setScore(e.target.value); setState("idle"); }} placeholder="–" aria-label="Score" /></td>
      <td className="p-2"><textarea className="input min-h-[34px] py-1 text-sm" rows={1} maxLength={2000} value={note} onChange={(e) => { setNote(e.target.value); setState("idle"); }} placeholder="Private note" aria-label="Note" /></td>
      <td className="p-2 whitespace-nowrap">
        <button className="btn btn-ghost px-2 py-1 text-xs" disabled={!dirty || state === "saving" || Number.isNaN(Number(score))} onClick={save}>Save</button>
        {state === "saved" && <span className="ml-1 text-xs text-emerald-400">✓</span>}
        {state === "error" && <span className="ml-1 text-xs text-rose-400">!</span>}
      </td>
    </tr>
  );
}

function History() {
  const sp = useSearchParams();
  const candidateId = sp.get("candidateId") ?? "";
  const [q, setQ] = useState("");
  const [reason, setReason] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; pageSize: number; sessions: Row[] } | null>(null);

  const qs = new URLSearchParams({ ...(q && { q }), ...(reason && { reason }), ...(candidateId && { candidateId }) }).toString();
  const load = useCallback(async () => {
    setData(await api(`/host/history?${qs}&page=${page}`));
  }, [qs, page]);
  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const completed = data?.sessions.filter((s) => s.durationSeconds && s.endReason !== "NO_SHOW") ?? [];
  const avg = completed.length ? Math.round(completed.reduce((a, s) => a + (s.durationSeconds ?? 0), 0) / completed.length) : null;

  return (
    <main className="mx-auto max-w-7xl space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">Session history</h1>
        <input className="input max-w-xs" placeholder="Search name, ID, email…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select className="input max-w-[180px]" value={reason} onChange={(e) => { setReason(e.target.value); setPage(1); }}>
          <option value="">All end reasons</option>
          {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        {candidateId && <a href="/host/history" className="text-sm underline">Clear candidate filter</a>}
        <a className="btn btn-primary ml-auto" href={`/api/host/history.csv?${qs}`} data-testid="csv-btn">⬇ Export CSV</a>
      </div>
      {data && <p className="text-sm text-white/50">{data.total} records{avg !== null ? ` · average on this page ${dur(avg)}` : ""}</p>}
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="text-left text-white/50">
            <tr className="border-b border-white/10"><th className="p-2">Started</th><th className="p-2">Candidate</th><th className="p-2">Duration</th><th className="p-2">End reason</th><th className="p-2">Score</th><th className="p-2">Note</th><th className="p-2" /></tr>
          </thead>
          <tbody>
            {data?.sessions.map((s) => (
              <EditableRow key={s.id} row={s} onSaved={(r) => setData((d) => d && { ...d, sessions: d.sessions.map((x) => (x.id === r.id ? r : x)) })} />
            ))}
            {data && !data.sessions.length && <tr><td colSpan={7} className="p-6 text-center text-white/40">No sessions yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Newer</button>
          <span className="text-sm text-white/60">Page {page} of {pages}</span>
          <button className="btn btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Older →</button>
        </div>
      )}
    </main>
  );
}

export default function HistoryPage() {
  return (
    <>
      <HostNav />
      <Suspense>
        <History />
      </Suspense>
    </>
  );
}
