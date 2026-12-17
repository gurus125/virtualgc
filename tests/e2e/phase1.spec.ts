import { test, expect } from "@playwright/test";
import { newCandidate, newHost, resetSlot, videoPlaying } from "./helpers";

test("media: candidate camera -> host + OBS feed; host game screen -> candidate; two-way audio", async ({ browser }) => {
  const host = await newHost(browser, { withGame: true });
  await resetSlot(host.page);
  await host.page.goto("/host");
  await host.page.getByTestId("share-btn").click();
  await expect(host.page.getByTestId("share-panel").getByText("Sharing", { exact: true })).toBeVisible({ timeout: 15_000 });
  await host.page.getByTestId("mic-btn").click();

  const cand = await newCandidate(browser, "Media Tester");
  await cand.page.goto("/lobby");
  await cand.page.getByTestId("join-btn").click();
  await cand.page.getByTestId("ready-btn").click();
  await expect(cand.page.getByTestId("game-visible")).toBeAttached({ timeout: 20_000 });
  await videoPlaying(cand.page, "[data-testid=candidate-stage] video");

  await expect(host.page.locator("[data-testid=candidate-monitor][data-live='1']")).toBeVisible({ timeout: 20_000 });
  await videoPlaying(host.page, "[data-testid=candidate-monitor] video");

  // OBS feed with the real secret token from the host account
  const { obsToken } = await (await host.page.request.get("/api/host/me")).json();
  const obs = await (await browser.newContext()).newPage();
  await obs.goto(`/host/obs-feed?token=${obsToken}&w=1280&h=720`);
  await expect(obs.locator("[data-testid=obs-feed][data-live='1']")).toBeVisible({ timeout: 20_000 });
  await videoPlaying(obs, "[data-testid=obs-feed] video");
  const box = await obs.getByTestId("obs-feed").boundingBox();
  expect(box?.width).toBe(1280);
  expect(box?.height).toBe(720);
  await expect(obs.locator("audio")).toHaveCount(0);

  // Two-way audio: each side receives the other's microphone track
  const hasAudio = () => [...document.querySelectorAll("audio")].some((a) => (a.srcObject as MediaStream | null)?.getAudioTracks().length);
  await host.page.waitForFunction(hasAudio);
  await cand.page.waitForFunction(hasAudio);

  // When the session ends the OBS feed goes black and the candidate is disconnected from media
  await host.page.getByTestId("end-session").click();
  await expect(obs.locator("[data-testid=obs-feed][data-live='0']")).toBeVisible({ timeout: 15_000 });

  // A bad OBS token gets nothing
  const bad = await (await browser.newContext()).newPage();
  const r = await bad.request.post("/api/obs/token", { data: { token: "x".repeat(32) } });
  expect(r.status()).toBe(401);
});
