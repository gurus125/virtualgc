// Starts Game Slot on this PC and gives you a public https link for candidates.
// Run it by double-clicking start.bat. Close the window (or press Ctrl+C) to stop.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const isWin = process.platform === "win32";
const ok = (cmd) => spawnSync(cmd, { shell: true, stdio: "ignore" }).status === 0;
const fail = (s) => {
  console.log(`\n[!] ${s}\n`);
  process.exit(1);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!fs.existsSync(".env") || !fs.existsSync(".next/BUILD_ID")) fail("Setup has not been done yet. Double-click setup.bat first.");
if (!process.env.VGC_NO_DOCKER) {
  if (!ok("docker info")) fail("Docker Desktop is not running. Open Docker Desktop, wait until it is running, then start again.");
  console.log("Starting the database...");
  if (!ok("docker compose up -d postgres")) fail("Could not start the database. Is Docker Desktop running?");
  for (let i = 0; i < 60 && !ok("docker compose exec -T postgres pg_isready -U vgc"); i++) await sleep(1000);
}

console.log("Opening the public link (Cloudflare Tunnel)...");
const cf = path.join(root, "tools", isWin ? "cloudflared.exe" : "cloudflared");
if (!fs.existsSync(cf)) fail("Cloudflare Tunnel is missing. Run setup.bat again.");
const tunnel = spawn(cf, ["tunnel", "--no-autoupdate", "--protocol", "http2", "--url", "http://localhost:3000"], { stdio: ["ignore", "pipe", "pipe"] });
const publicUrl = await new Promise((resolve) => {
  const t = setTimeout(() => resolve(null), 45_000);
  const onData = (d) => {
    const m = String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m) {
      clearTimeout(t);
      resolve(m[0]);
    }
  };
  tunnel.stdout.on("data", onData);
  tunnel.stderr.on("data", onData);
});
if (!publicUrl) fail("Could not get a public link from Cloudflare. Check your internet and try again.");

console.log("Starting the app...");
const app = spawn("npx", ["tsx", "server/index.ts"], {
  shell: isWin,
  stdio: ["ignore", "pipe", "inherit"],
  env: { ...process.env, NODE_ENV: "production", APP_BASE_URL: publicUrl },
});
let started = false;
app.stdout.on("data", (d) => {
  const s = String(d);
  if (!started && s.includes("server.started")) {
    started = true;
    showInfo();
  }
  // Keep important lines visible; hide routine logs.
  for (const line of s.split("\n")) if (/"level":"(warn|error)"/.test(line)) console.log(line);
});

async function showInfo() {
  let obs = "";
  try {
    const { PrismaClient } = await import("@prisma/client");
    const prisma = new PrismaClient();
    const host = await prisma.host.findFirst();
    await prisma.$disconnect();
    if (host) obs = `http://localhost:3000/host/obs-feed?token=${host.obsToken}`;
  } catch {}
  console.log(`
==================================================================
  GAME SLOT IS RUNNING

  Link for candidates (send this):
     ${publicUrl}

  Host page (open on this PC):
     http://localhost:3000/host

  OBS Browser Source URL (stays the same every day):
     ${obs || "see Settings on the host page"}

  Keep this window open. Close it to stop.
  The candidate link changes each time you start.
==================================================================
`);
  if (isWin) spawn("cmd", ["/c", "start", "", "http://localhost:3000/host"], { stdio: "ignore", detached: true });
}

const stop = () => {
  tunnel.kill();
  app.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
tunnel.on("exit", () => {
  console.log("\n[!] The public link stopped. Close this window and start again.");
});
app.on("exit", (code) => {
  console.log(`\n[!] The app stopped (code ${code}). Close this window and start again.`);
  tunnel.kill();
  process.exit(1);
});
