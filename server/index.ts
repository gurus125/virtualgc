import http from "node:http";
import express from "express";
import next from "next";
import { config } from "./config";
import { log } from "./log";
import { buildApi } from "./api";
import { pageGuard } from "./pageGuard";

async function main() {
  const nextApp = next({ dev: config.dev });
  const handle = nextApp.getRequestHandler();
  await nextApp.prepare();

  const app = express();
  app.set("trust proxy", 1); // behind Caddy / tunnel: needed for secure cookies + rate limiting
  app.disable("x-powered-by");

  const server = http.createServer(app);
  app.use("/api", await buildApi(server));
  app.use(pageGuard);
  app.all("/{*any}", (req, res) => handle(req, res));

  server.listen(config.port, () => {
    log.info("server.started", { port: config.port, dev: config.dev, livekit: config.livekit.url });
  });
}

main().catch((err) => {
  log.error("server.crashed", { err: String(err?.stack ?? err) });
  process.exit(1);
});
