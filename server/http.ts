import type { Request, Response, NextFunction, RequestHandler } from "express";
import { ZodError, type ZodType } from "zod";
import { SlotError } from "./slot/engine";
import { log } from "./log";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

/** Wrap an async handler so thrown errors become JSON responses. */
export const ah =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "), "INVALID");
  return r.data;
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err instanceof SlotError) return res.status(409).json({ error: err.message, code: err.code });
  if (err instanceof ZodError) return res.status(400).json({ error: "Invalid input", code: "INVALID" });
  log.error("http.unhandled", { path: req.path, err: String((err as Error)?.stack ?? err) });
  res.status(500).json({ error: "Something went wrong" });
}
