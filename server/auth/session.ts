import type { IncomingMessage } from "node:http";
import type { Request, Response, NextFunction } from "express";
import { SignJWT, jwtVerify } from "jose";
import { parseCookie } from "cookie";
import { config } from "../config";

/**
 * Login sessions are signed JWTs in httpOnly, sameSite cookies.
 * Candidate and host use different cookies so staff can test both in one browser.
 */
export const COOKIE = { candidate: "vgc_c", host: "vgc_h" } as const;
const MAX_AGE = { candidate: 30 * 24 * 3600, host: 7 * 24 * 3600 };
const key = new TextEncoder().encode(config.sessionSecret);

export type CandidateAuth = { role: "candidate"; candidateId: string };
export type HostAuth = { role: "host"; hostId: string };

async function sign(payload: Record<string, unknown>, maxAge: number) {
  return new SignJWT(payload).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(`${maxAge}s`).sign(key);
}

async function verify(token: string | undefined) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    return payload;
  } catch {
    return null;
  }
}

function cookieOpts(maxAge: number) {
  return { httpOnly: true, sameSite: "lax" as const, secure: !config.dev || config.appBaseUrl.startsWith("https"), path: "/", maxAge: maxAge * 1000 };
}

export async function setCandidateCookie(res: Response, candidateId: string) {
  res.cookie(COOKIE.candidate, await sign({ sub: candidateId, r: "c" }, MAX_AGE.candidate), cookieOpts(MAX_AGE.candidate));
}
export async function setHostCookie(res: Response, hostId: string) {
  res.cookie(COOKIE.host, await sign({ sub: hostId, r: "h" }, MAX_AGE.host), cookieOpts(MAX_AGE.host));
}
export function clearCookies(res: Response, which: "candidate" | "host") {
  res.clearCookie(COOKIE[which], { path: "/" });
}

function cookiesOf(req: IncomingMessage) {
  return parseCookie(req.headers.cookie ?? "");
}

export async function readCandidate(req: IncomingMessage): Promise<CandidateAuth | null> {
  const p = await verify(cookiesOf(req)[COOKIE.candidate]);
  return p?.r === "c" && typeof p.sub === "string" ? { role: "candidate", candidateId: p.sub } : null;
}
export async function readHost(req: IncomingMessage): Promise<HostAuth | null> {
  const p = await verify(cookiesOf(req)[COOKIE.host]);
  return p?.r === "h" && typeof p.sub === "string" ? { role: "host", hostId: p.sub } : null;
}

declare module "express-serve-static-core" {
  interface Request {
    candidate?: CandidateAuth;
    hostAuth?: HostAuth;
  }
}

/** Express middleware: requires a host login. */
export async function requireHost(req: Request, res: Response, next: NextFunction) {
  const h = await readHost(req);
  if (!h) return res.status(401).json({ error: "Host login required" });
  req.hostAuth = h;
  next();
}

/** Express middleware: requires a candidate login. (Account status is checked by the route.) */
export async function requireCandidate(req: Request, res: Response, next: NextFunction) {
  const c = await readCandidate(req);
  if (!c) return res.status(401).json({ error: "Please log in" });
  req.candidate = c;
  next();
}
