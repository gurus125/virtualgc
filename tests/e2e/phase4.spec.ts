import { test, expect } from "@playwright/test";
import { newCandidate, newHost, resetSlot, videoPlaying } from "./helpers";

test.describe.configure({ mode: "serial" });

test("full run: three candidates in sequence with only normal host controls; history is correct", async ({ browser }) => {
  test.setTimeout(240_000);
  const host = await newHost(browser, { withGame: true });
  await resetSlot(host.page, { sessionMaxMinutes: 1, reservationSeconds: 60 });
  await host.page.goto("/host");
  await host.page.getByTestId("share-btn").click();
  await expect(host.page.getByTestId("share-panel").getByText("Sharing", { exact: true })).toBeVisible({ timeout: 15_000 });
  const t0 = Date.now();

  const names = ["Seq One", "Seq Two", "Seq Three"];
  const cands = [];
  for (const n of names) cands.push(await newCandidate(browser, n));
  for (const c of cands) {
    await c.page.goto("/lobby");
    await c.page.getByTestId("join-btn").click();
  }
  await expect(cands[1].page.getByTestId("position")).toHaveText("1st");
  await expect(cands[2].page.getByTestId("position")).toHaveText("2nd");
  // People waiting can watch the game (spectators)
  await videoPlaying(cands[2].page, "[data-testid=spectator-view] video");

  // 1) Plays ~5 s, host ends the session -> COMPLETED; #2 is called automatically
  await cands[0].page.getByTestId("ready-btn").click();
  await expect(cands[0].page.getByTestId("game-visible")).toBeAttached({ timeout: 20_000 });
  await host.page.getByRole("button", { name: "Look up" }).click();
  await expect(cands[0].page.getByTestId("banner")).toHaveText("Look up");
  await cands[0].page.waitForTimeout(5_000);
  await host.page.getByTestId("end-session").click();
  await expect(cands[0].page.getByRole("heading", { name: "Thanks for playing!" })).toBeVisible();
  await expect(cands[1].page.getByTestId("reserved")).toBeVisible();
  await expect(cands[2].page.getByTestId("position")).toHaveText("1st");

  // 2) Plays until the 1-minute limit -> warning, then TIMEOUT; #3 is called automatically
  await cands[1].page.getByTestId("ready-btn").click();
  await expect(cands[1].page.getByTestId("ending-soon")).toBeVisible({ timeout: 10_000 });
  await expect(cands[1].page.getByRole("heading", { name: "Time's up!" })).toBeVisible({ timeout: 75_000 });
  await expect(cands[2].page.getByTestId("reserved")).toBeVisible();

  // 3) Plays ~3 s, host kicks -> KICKED; slot is empty
  await cands[2].page.getByTestId("ready-btn").click();
  await expect(cands[2].page.getByTestId("candidate-stage")).toBeVisible();
  await cands[2].page.waitForTimeout(3_000);
  host.page.once("dialog", (d) => d.accept());
  await host.page.getByTestId("kick").click();
  await expect(cands[2].page.getByRole("heading", { name: "Session ended" })).toBeVisible();
  await expect(host.page.getByTestId("slot-state")).toHaveText("EMPTY");

  // History: durations and reasons
  const hist = await (await host.page.request.get("/api/host/history?q=Seq")).json();
  const mine = hist.sessions.filter((s: { startedAt: string }) => new Date(s.startedAt).getTime() >= t0 - 1000);
  const by = (n: string) => mine.find((s: { name: string }) => s.name === n);
  expect(by("Seq One").endReason).toBe("COMPLETED");
  expect(by("Seq One").durationSeconds).toBeGreaterThanOrEqual(4);
  expect(by("Seq One").durationSeconds).toBeLessThanOrEqual(12);
  expect(by("Seq Two").endReason).toBe("TIMEOUT");
  expect(by("Seq Two").durationSeconds).toBeGreaterThanOrEqual(59);
  expect(by("Seq Two").durationSeconds).toBeLessThanOrEqual(63);
  expect(by("Seq Three").endReason).toBe("KICKED");
  expect(by("Seq Three").durationSeconds).toBeGreaterThanOrEqual(2);
  expect(by("Seq Three").durationSeconds).toBeLessThanOrEqual(10);

  // History page: note + score, then CSV export
  await host.page.goto("/host/history");
  await host.page.getByPlaceholder("Search name, ID, email…").fill("Seq One");
  const row = host.page.getByTestId("history-row").first();
  await expect(row).toContainText("Seq One");
  await expect(row.getByTestId("history-reason")).toHaveText("COMPLETED");
  await row.getByLabel("Score").fill("87");
  await row.getByLabel("Note").fill("Good lighting, =needs closer framing");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row.getByText("✓")).toBeVisible();
  const csv = await (await host.page.request.get("/api/host/history.csv?q=Seq%20One")).text();
  expect(csv).toContain("session_id,display_id,name");
  expect(csv).toContain(",87,");
  expect(csv).toContain("Good lighting");

  await resetSlot(host.page, { sessionMaxMinutes: 10 });
  for (const c of cands) await c.ctx.close();
});

test("settings page saves and OBS token can be regenerated", async ({ browser }) => {
  const host = await newHost(browser);
  await host.page.goto("/host/settings");
  await host.page.fill("input[name=reservationSeconds]", "45");
  await host.page.getByTestId("save-settings").click();
  await expect(host.page.getByText("Saved")).toBeVisible();
  expect((await (await host.page.request.get("/api/host/settings")).json()).reservationSeconds).toBe(45);
  const before = await host.page.getByTestId("obs-url").inputValue();
  host.page.once("dialog", (d) => d.accept());
  await host.page.getByRole("button", { name: "Regenerate secret URL" }).click();
  await expect(host.page.getByTestId("obs-url")).not.toHaveValue(before);
  const oldToken = new URL(before).searchParams.get("token");
  expect((await host.page.request.post("/api/obs/token", { data: { token: oldToken } })).status()).toBe(401);
  await resetSlot(host.page, { reservationSeconds: 60 });
});
