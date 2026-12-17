import fs from "node:fs";
import path from "node:path";

// Load .env for local runs (Docker/production pass real environment variables instead).
const envFile = path.join(process.cwd(), ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") throw new Error(`Missing environment variable ${name}`);
  return v;
}

const dev = process.env.NODE_ENV !== "production";

export const config = {
  dev,
  port: Number(process.env.PORT ?? 3000),
  appBaseUrl: req("APP_BASE_URL", "http://localhost:3000").replace(/\/$/, ""),
  sessionSecret: req("SESSION_SECRET", dev ? "dev-only-secret-change-me-dev-only-secret" : undefined),
  livekit: {
    url: req("LIVEKIT_URL", "ws://localhost:7880"),
    apiUrl: (process.env.LIVEKIT_API_URL || req("LIVEKIT_URL", "ws://localhost:7880")).replace(/^ws/, "http"),
    apiKey: req("LIVEKIT_API_KEY", dev ? "devkey" : undefined),
    apiSecret: req("LIVEKIT_API_SECRET", dev ? "secret" : undefined),
    room: process.env.LIVEKIT_ROOM || "game",
  },
  smtp: {
    host: process.env.SMTP_HOST || "",
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
    secure: process.env.SMTP_SECURE === "true",
    from: process.env.EMAIL_FROM || "Game Slot <no-reply@example.com>",
  },
};

if (!dev && config.sessionSecret.length < 32) {
  throw new Error("SESSION_SECRET must be at least 32 characters in production");
}

/** Automated tests hammer the API from one IP; rate limits are skipped only in that dev-only mode. */
export const skipRateLimits = dev && process.env.ENABLE_DEV_LOGIN === "1";
