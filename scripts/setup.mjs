// First-time setup for running Game Slot on your own Windows PC.
// Run it by double-clicking setup.bat. Safe to run again to change answers.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const rl = readline.createInterface({ input, output });
const isWin = process.platform === "win32";

const say = (s = "") => console.log(s);
const step = (n, s) => say(`\n=== Step ${n}: ${s} ===`);
const fail = (s) => {
  say(`\n[!] ${s}\n`);
  process.exit(1);
};
const run = (cmd) => {
  const r = spawnSync(cmd, { shell: true, stdio: "inherit" });
  if (r.status !== 0) fail(`This command failed: ${cmd}`);
};
const ok = (cmd) => spawnSync(cmd, { shell: true, stdio: "ignore" }).status === 0;

function readEnv() {
  const env = {};
  if (fs.existsSync(".env"))
    for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
      const m = line.match(/^([A-Z_]+)=(.*)$/);
      if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
    }
  return env;
}

async function ask(question, current, { secret = false, required = true } = {}) {
  const shown = current ? (secret ? " [press Enter to keep the saved one]" : ` [${current}]`) : "";
  for (;;) {
    const a = (await rl.question(`${question}${shown}: `)).trim();
    if (a) return a;
    if (current) return current;
    if (!required) return "";
    say("   Please type an answer.");
  }
}

say("Game Slot: first-time setup");
say("You can run this again any time to change your answers.");

step(1, "Checking Docker Desktop");
if (!ok("docker --version")) fail("Docker Desktop is not installed. Install it from https://www.docker.com/products/docker-desktop/ then run setup again.");
if (!ok("docker info")) fail("Docker Desktop is installed but not running. Open Docker Desktop, wait until it says it is running, then run setup again.");
say("Docker is running.");

const env = readEnv();

step(2, "Video service (LiveKit Cloud, free)");
say("1. Go to https://cloud.livekit.io and sign up (free).");
say("2. Create a project. Open Settings -> Keys (or 'API Keys'), create a key.");
say("3. Copy the three values it shows and paste them here.");
const lkUrl = await ask("   LiveKit URL (starts with wss://)", env.LIVEKIT_URL?.startsWith("wss://") ? env.LIVEKIT_URL : "");
if (!lkUrl.startsWith("wss://")) fail("The LiveKit URL must start with wss://");
const lkKey = await ask("   API Key", env.LIVEKIT_API_KEY !== "devkey" ? env.LIVEKIT_API_KEY : "");
const lkSecret = await ask("   API Secret", env.LIVEKIT_API_SECRET !== "secret" ? env.LIVEKIT_API_SECRET : "", { secret: true });

step(3, "Email for login links (Gmail)");
say("1. Use a Gmail account with 2-Step Verification turned on.");
say("2. Open https://myaccount.google.com/apppasswords and create an app password named 'Game Slot'.");
say("3. Paste the 16-letter password here (spaces are fine).");
const gmail = await ask("   Gmail address", env.SMTP_USER || "");
const gpass = (await ask("   Gmail app password", env.SMTP_PASS || "", { secret: true })).replace(/\s+/g, "");

step(4, "Your host login");
const hostEmail = await ask("   Host email (used to log in to the host page)", env.HOST_EMAIL && env.HOST_EMAIL !== "host@example.com" ? env.HOST_EMAIL : gmail);
let hostPass = await ask("   Host password (10+ characters)", env.HOST_PASSWORD && env.HOST_PASSWORD !== "change-me" ? env.HOST_PASSWORD : "", { secret: true });
while (hostPass.length < 10) hostPass = await ask("   Too short. Host password (10+ characters)", "", { secret: true });
rl.close();

// Find a free port for the database (5432 is often taken by an installed PostgreSQL).
const portFree = (port) =>
  new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "0.0.0.0");
  });
// Stop our own old database container first so its port counts as free.
spawnSync("docker compose stop postgres", { shell: true, stdio: "ignore" });
let pgPort = Number(env.PG_PORT) || 55432;
if (!(await portFree(pgPort))) {
  pgPort = 0;
  for (let p = 55432; p < 55500; p++) if (await portFree(p)) { pgPort = p; break; }
  if (!pgPort) fail("Could not find a free port for the database.");
}

const q = (v) => (/[$']/.test(v) && !v.includes("'") ? `'${v}'` : /[\s#"$]/.test(v) ? `"${v.replace(/"/g, "")}"` : v);
const lines = {
  APP_BASE_URL: "http://localhost:3000",
  PORT: "3000",
  SESSION_SECRET: env.SESSION_SECRET && env.SESSION_SECRET.length >= 32 && !env.SESSION_SECRET.startsWith("change-me") ? env.SESSION_SECRET : randomBytes(32).toString("hex"),
  PG_PORT: String(pgPort),
  DATABASE_URL: `postgresql://vgc:vgc@localhost:${pgPort}/vgc`,
  LIVEKIT_URL: lkUrl,
  LIVEKIT_API_URL: "",
  LIVEKIT_API_KEY: lkKey,
  LIVEKIT_API_SECRET: lkSecret,
  LIVEKIT_ROOM: "game",
  HOST_EMAIL: hostEmail.toLowerCase(),
  HOST_PASSWORD: hostPass,
  SMTP_HOST: "smtp.gmail.com",
  SMTP_PORT: "465",
  SMTP_SECURE: "true",
  SMTP_USER: gmail,
  SMTP_PASS: gpass,
  EMAIL_FROM: `Game Slot <${gmail}>`,
};
fs.writeFileSync(".env", Object.entries(lines).map(([k, v]) => `${k}=${q(v)}`).join("\n") + "\n");
say("\nSaved your settings in the .env file (keep it private).");

step(5, "Starting the database");
say(`Using port ${pgPort} for the database.`);
run("docker compose up -d --force-recreate postgres");
say("Waiting for the database to be ready...");
let dbReady = false;
for (let i = 0; i < 60; i++) {
  if (ok("docker compose exec -T postgres pg_isready -U vgc")) {
    dbReady = true;
    break;
  }
  await new Promise((r) => setTimeout(r, 1000));
}
if (!dbReady) fail("The database did not start. Restart Docker Desktop and run setup again.");
say("Database is ready.");

step(6, "Installing the app (this can take a few minutes)");
run("npm install --no-audit --no-fund");
// Newer npm versions skip packages' install scripts, so prepare Prisma explicitly.
run("npx prisma generate");
run("npx prisma migrate deploy");
run("npx tsx prisma/seed.ts");
run("npm run build");

step(7, "Downloading Cloudflare Tunnel (free https link)");
const cf = path.join(root, "tools", isWin ? "cloudflared.exe" : "cloudflared");
if (fs.existsSync(cf)) say("Already downloaded.");
else {
  fs.mkdirSync(path.dirname(cf), { recursive: true });
  const file = isWin ? "cloudflared-windows-amd64.exe" : process.platform === "darwin" ? null : "cloudflared-linux-amd64";
  if (!file) fail("On a Mac, install cloudflared with: brew install cloudflared");
  const res = await fetch(`https://github.com/cloudflare/cloudflared/releases/latest/download/${file}`);
  if (!res.ok) fail(`Could not download cloudflared (HTTP ${res.status}). Check your internet and run setup again.`);
  fs.writeFileSync(cf, Buffer.from(await res.arrayBuffer()));
  if (!isWin) fs.chmodSync(cf, 0o755);
  say("Downloaded.");
}

say("\n==============================================");
say(" Setup finished!");
say(" Next: double-click start.bat on each play day.");
say("==============================================\n");
