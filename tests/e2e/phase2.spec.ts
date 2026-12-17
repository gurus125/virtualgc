import { test, expect } from "@playwright/test";
import { newCandidate, newHost, resetSlot } from "./helpers";

test.describe.configure({ mode: "serial" });

test("only one candidate can ever hold the slot: simultaneous joins", async ({ browser }) => {
  const host = await newHost(browser);
  await resetSlot(host.page);
  const cands = await Promise.all(Array.from({ length: 6 }, (_, i) => newCandidate(browser, `Racer ${i}`)));
  const results = await Promise.all(cands.map((c) => c.page.request.post("/api/queue/join").then((r) => r.json())));
  expect(results.filter((r) => r.status === "reserved")).toHaveLength(1);
  expect(results.filter((r) => r.status === "queued").map((r) => r.position).sort()).toEqual([1, 2, 3, 4, 5]);
  // Double-join is refused
  const again = await cands[0].page.request.post("/api/queue/join");
  expect(again.status()).toBe(409);
  await Promise.all(cands.map((c) => c.ctx.close()));
});

test("queue positions update live; no-show is skipped after the timeout", async ({ browser }) => {
  const host = await newHost(browser);
  await resetSlot(host.page, { reservationSeconds: 10 });
  await host.page.goto("/host");
  const a = await newCandidate(browser, "Alice");
  const b = await newCandidate(browser, "Bob");
  const c = await newCandidate(browser, "Cara");
  for (const x of [a, b, c]) await x.page.goto("/lobby");

  await a.page.getByTestId("join-btn").click();
  await expect(a.page.getByTestId("reserved")).toBeVisible();
  await b.page.getByTestId("join-btn").click();
  await c.page.getByTestId("join-btn").click();
  await expect(b.page.getByTestId("position")).toHaveText("1st");
  await expect(c.page.getByTestId("position")).toHaveText("2nd");
  await expect(host.page.getByTestId("queue-row")).toHaveCount(2);
  await expect(host.page.getByTestId("slot-state")).toHaveText("RESERVED");

  // Alice never taps "I'm ready" -> NO_SHOW after 10 s, Bob is called, Cara moves up live
  await expect(a.page.getByTestId("done")).toBeVisible({ timeout: 20_000 });
  await expect(a.page.getByRole("heading", { name: "Turn missed" })).toBeVisible();
  await expect(b.page.getByTestId("reserved")).toBeVisible();
  await expect(c.page.getByTestId("position")).toHaveText("1st");
  await expect(host.page.getByTestId("slot-candidate")).toContainText("Bob");

  // Bob leaves -> Cara is called
  await b.page.getByText("Give up my turn").click();
  await expect(c.page.getByTestId("reserved")).toBeVisible();
  const hist = await (await host.page.request.get("/api/host/history?reason=NO_SHOW")).json();
  expect(hist.sessions.some((s: { name: string }) => s.name === "Alice")).toBeTruthy();
  for (const x of [a, b, c]) await x.ctx.close();
});

test("closing the candidate tab frees the slot after the grace period", async ({ browser }) => {
  // Server runs with SLOT_HEARTBEAT_TIMEOUT_MS=4000 SLOT_RECONNECT_GRACE_MS=4000 for this test.
  const host = await newHost(browser, { withGame: true });
  await resetSlot(host.page);
  await host.page.goto("/host");
  const a = await newCandidate(browser, "Dana");
  const b = await newCandidate(browser, "Eli");
  await a.page.goto("/lobby");
  await a.page.getByTestId("join-btn").click();
  await a.page.getByTestId("ready-btn").click();
  await expect(a.page.getByTestId("candidate-stage")).toBeVisible();
  await expect(host.page.getByTestId("slot-state")).toHaveText("OCCUPIED");
  await expect(host.page.locator("[data-testid=candidate-monitor][data-live='1']")).toBeVisible({ timeout: 20_000 });
  await b.page.goto("/lobby");
  await b.page.getByTestId("join-btn").click();
  await expect(b.page.getByTestId("position")).toHaveText("1st");

  await a.ctx.close(); // tab closed: heartbeats stop
  await expect(host.page.getByText("Candidate disconnected")).toBeVisible({ timeout: 10_000 });
  await expect(b.page.getByTestId("reserved")).toBeVisible({ timeout: 15_000 });
  await expect(host.page.getByTestId("slot-candidate")).toContainText("Eli");
  await expect(host.page.locator("[data-testid=candidate-monitor][data-live='0']")).toBeVisible({ timeout: 10_000 });
  const hist = await (await host.page.request.get("/api/host/history?reason=DISCONNECTED")).json();
  expect(hist.sessions.some((s: { name: string }) => s.name === "Dana")).toBeTruthy();
  await b.ctx.close();
});

test("host controls: end session auto-calls next, pause intake, skip, extend", async ({ browser }) => {
  const host = await newHost(browser);
  await resetSlot(host.page);
  await host.page.goto("/host");
  const a = await newCandidate(browser, "Finn");
  const b = await newCandidate(browser, "Gia");
  await a.page.goto("/lobby");
  await a.page.getByTestId("join-btn").click();
  await a.page.getByTestId("ready-btn").click();
  await expect(a.page.getByTestId("timer")).toBeVisible();
  await b.page.goto("/lobby");
  await b.page.getByTestId("join-btn").click();

  await host.page.getByTestId("extend").click();
  await expect(host.page.getByText(/1[12]:\d\d left/)).toBeVisible();

  // Instruction banner
  await host.page.getByRole("button", { name: "Look left" }).click();
  await expect(a.page.getByTestId("banner")).toHaveText("Look left");

  await host.page.getByTestId("pause-intake").click();
  await expect(host.page.getByText("Intake paused")).toBeVisible();
  await host.page.getByTestId("end-session").click();
  await expect(a.page.getByRole("heading", { name: "Thanks for playing!" })).toBeVisible();
  await expect(host.page.getByTestId("slot-state")).toHaveText("EMPTY");
  await expect(b.page.getByTestId("position")).toHaveText("1st");
  await host.page.getByTestId("start-next").click();
  await expect(b.page.getByTestId("reserved")).toBeVisible();
  await host.page.getByTestId("skip").click();
  await expect(b.page.getByTestId("done")).toBeVisible();
  await host.page.getByTestId("pause-intake").click();
  await expect(host.page.getByTestId("slot-candidate")).toContainText("Gia"); // only one waiting -> called again
  await a.ctx.close();
  await b.ctx.close();
});
