import type http from "node:http";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { config, skipRateLimits } from "./config";
import { errorHandler } from "./http";
import { log } from "./log";
import { slotService } from "./slot/service";
import { attachRealtime } from "./realtime";
import { authRoutes } from "./routes/auth";
import { candidateRoutes } from "./routes/candidate";
import { hostRoutes } from "./routes/host";
import { devRoutes } from "./routes/dev";

export async function buildApi(server: http.Server) {
  await slotService.start();
  const rt = attachRealtime(server, slotService);
  const hooks = { onCandidateBlocked: (id: string, reason: string) => void rt.kickCandidate(id, reason) };

  const r = express.Router();
  r.use(express.json({ limit: "32kb" }));
  r.use((_req, res, next) => {
    res.setHeader("cache-control", "no-store");
    next();
  });

  r.get("/health", (_req, res) => res.json({ ok: true }));
  if (config.dev && process.env.ENABLE_DEV_LOGIN === "1") {
    log.warn("dev.login_routes_enabled");
    r.use("/dev", devRoutes());
  }
  r.use(authRoutes(slotService, hooks));
  r.use("/host", hostRoutes(slotService, hooks));
  r.use("/queue/join", rateLimit({ skip: () => skipRateLimits, windowMs: 60_000, limit: 20, message: { error: "Too many attempts" } }));
  r.use(candidateRoutes(slotService));

  r.use((_req, res) => res.status(404).json({ error: "not found" }));
  r.use(errorHandler);
  return r;
}
