import type { Request, Response, NextFunction } from "express";
import { readCandidate, readHost } from "./auth/session";

const CANDIDATE_PAGES = /^\/(lobby|session|done)(\/|$)/;
const HOST_PUBLIC = /^\/host\/(login|obs-feed)(\/|$)/;
const HOST_PAGES = /^\/host(\/|$)/;

/**
 * Server-side protection for pages: unauthenticated visitors never get the
 * lobby, session or host pages, they are redirected to the right login page.
 * (APIs are protected separately by requireCandidate / requireHost.)
 */
export async function pageGuard(req: Request, res: Response, next: NextFunction) {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const p = req.path;
  if (p.startsWith("/_next") || p.startsWith("/api") || p.startsWith("/socket.io")) return next();
  if (p === "/" && (await readCandidate(req))) return res.redirect(302, "/lobby");
  if (CANDIDATE_PAGES.test(p) && !(await readCandidate(req))) return res.redirect(302, "/login");
  if (HOST_PAGES.test(p) && !HOST_PUBLIC.test(p) && !(await readHost(req))) return res.redirect(302, "/host/login");
  next();
}
