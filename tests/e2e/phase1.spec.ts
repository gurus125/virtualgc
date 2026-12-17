import { test, expect, type Page } from "@playwright/test";
import path from "node:path";

async function videoPlaying(page: Page, selector: string) {
  return page.waitForFunction((sel) => {
    const v = document.querySelector(sel) as HTMLVideoElement | null;
    return !!v && v.videoWidth > 0 && v.readyState >= 2 && !v.paused;
  }, selector, { timeout: 30_000 });
}

test("phase 1: candidate camera -> host + OBS; host screen -> candidate", async ({ browser }) => {
  const ctx = await browser.newContext();
  const game = await ctx.newPage();
  await game.goto("file://" + path.resolve("tests/e2e/fixtures/fake-game.html"));

  const host = await ctx.newPage();
  await host.goto("/host");
  await expect(host.getByText("Connected to LiveKit")).toBeVisible({ timeout: 20_000 });
  await host.getByTestId("share-btn").click();
  await expect(host.getByTestId("share-panel").getByText("Sharing", { exact: true })).toBeVisible({ timeout: 15_000 });
  await host.getByTestId("mic-btn").click();

  const cand = await (await browser.newContext()).newPage();
  await cand.goto("/session");
  await cand.getByTestId("ready-btn").click();
  await expect(cand.getByTestId("game-visible")).toBeAttached({ timeout: 20_000 });
  await videoPlaying(cand, "[data-testid=candidate-stage] video");

  await expect(host.locator("[data-testid=candidate-monitor][data-live='1']")).toBeVisible({ timeout: 20_000 });
  await videoPlaying(host, "[data-testid=candidate-monitor] video");

  const obs = await (await browser.newContext()).newPage();
  await obs.goto("/host/obs-feed?token=test&w=1280&h=720");
  await expect(obs.locator("[data-testid=obs-feed][data-live='1']")).toBeVisible({ timeout: 20_000 });
  await videoPlaying(obs, "[data-testid=obs-feed] video");
  // OBS page must stay silent and borderless
  const box = await obs.getByTestId("obs-feed").boundingBox();
  expect(box?.width).toBe(1280);
  expect(box?.height).toBe(720);

  // Two-way audio: each side receives the other's microphone track
  await host.waitForFunction(() => [...document.querySelectorAll("audio")].some((a) => (a.srcObject as MediaStream | null)?.getAudioTracks().length));
  await cand.waitForFunction(() => [...document.querySelectorAll("audio")].some((a) => (a.srcObject as MediaStream | null)?.getAudioTracks().length));
  await expect(obs.locator("audio")).toHaveCount(0);
});
