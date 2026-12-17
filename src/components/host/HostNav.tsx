"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/api";

const LINKS = [
  { href: "/host", label: "Dashboard" },
  { href: "/host/history", label: "History" },
  { href: "/host/candidates", label: "Candidates" },
  { href: "/host/settings", label: "Settings" },
];

export function HostNav() {
  const path = usePathname();
  const router = useRouter();
  return (
    <header className="sticky top-0 z-10 border-b border-white/10 bg-[#0b0d12]/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-1 px-4 py-2">
        <span className="mr-4 font-bold">🎮 Game Slot · Host</span>
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={`rounded-md px-3 py-1.5 text-sm ${path === l.href ? "bg-white/15" : "text-white/60 hover:bg-white/10"}`}>
            {l.label}
          </Link>
        ))}
        <button
          className="ml-auto text-sm text-white/50 hover:text-white"
          onClick={async () => {
            await api("/auth/host-logout", {});
            router.replace("/host/login");
          }}
        >
          Log out
        </button>
      </div>
    </header>
  );
}
