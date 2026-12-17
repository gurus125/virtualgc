import { expect, type Browser, type Page } from "@playwright/test";
import path from "node:path";

/** Requires the server to run with ENABLE_DEV_LOGIN=1 (see README → Testing). */
export async function newCandidate(browser: Browser, name: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const r = await page.request.post("/api/dev/login-candidate", { data: { name } });
  expect(r.ok()).toBeTruthy();
  const info = (await r.json()) as { id: string; displayId: string };
  return { ctx, page, ...info };
}

export async function newHost(browser: Browser, opts: { withGame?: boolean } = {}) {
  const ctx = await browser.newContext();
  let game: Page | undefined;
  if (opts.withGame) {
    game = await ctx.newPage();
    await game.goto("file://" + path.resolve("tests/e2e/fixtures/fake-game.html"));
  }
  const page = await ctx.newPage();
  const r = await page.request.post("/api/dev/login-host");
  expect(r.ok()).toBeTruthy();
  return { ctx, page, game };
}

/** Put the slot back to EMPTY with an empty queue and default-ish settings. */
export async function resetSlot(host: Page, settings: Partial<Record<string, unknown>> = {}) {
  const st = await (await host.request.get("/api/host/settings")).json();
  await host.request.post("/api/host/settings", {
    data: {
      sessionMaxMinutes: 10,
      reservationSeconds: 60,
      requireApproval: false,
      placeholderImageUrl: null,
      defaultResolution: st.defaultResolution ?? "720p",
      defaultFps: st.defaultFps ?? 30,
      registrationCode: st.registrationCode || "STAFF123",
      requirePortrait: false,
      ...settings,
    },
  });
  await host.request.post("/api/host/pause-intake", { data: { paused: true } });
  for (let i = 0; i < 200; i++) {
    const me = await (await host.request.get("/api/host/me")).json();
    const { slot, queue } = me.state;
    if (slot.state !== "EMPTY") await host.request.post("/api/host/kick");
    else if (queue.length) await host.request.post("/api/host/queue/remove", { data: { entryId: queue[0].entryId } });
    else break;
  }
  await host.request.post("/api/host/pause-intake", { data: { paused: false } });
}

export async function videoPlaying(page: Page, selector: string) {
  await page.waitForFunction(
    (sel) => {
      const v = document.querySelector(sel) as HTMLVideoElement | null;
      return !!v && v.videoWidth > 0 && v.readyState >= 2 && !v.paused;
    },
    selector,
    { timeout: 30_000 },
  );
}
