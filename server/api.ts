import type http from "node:http";
import express from "express";
import { mintToken } from "./livekit";

/** Phase 1 API: an open token endpoint for the proof of concept (locked down in Phase 3). */
export async function buildApi(_server: http.Server) {
  const r = express.Router();
  r.use(express.json({ limit: "32kb" }));

  r.post("/livekit/token", async (req, res) => {
    const role = req.body?.role;
    if (role === "host") return res.json(await mintToken("host"));
    if (role === "obs") return res.json(await mintToken("obs"));
    if (role === "candidate") return res.json(await mintToken("candidate", { candidateId: "poc", name: "Candidate" }));
    res.status(400).json({ error: "bad role" });
  });

  r.post("/obs/token", async (_req, res) => res.json(await mintToken("obs")));

  r.use((_req, res) => res.status(404).json({ error: "not found" }));
  return r;
}
