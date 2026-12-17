import { test, expect } from "@playwright/test";
import { decodeJwt } from "jose";
import { newCandidate, newHost, resetSlot } from "./helpers";

test.describe.configure({ mode: "serial" });

test("unauthenticated users cannot reach lobby, session or host pages or APIs", async ({ page }) => {
  for (const p of ["/lobby", "/session", "/done"]) {
    await page.goto(p);
    await expect(page).toHaveURL(/\/login$/);
  }
  for (const p of ["/host", "/host/history", "/host/settings", "/host/candidates"]) {
    await page.goto(p);
    await expect(page).toHaveURL(/\/host\/login$/);
  }
  expect((await page.request.get("/api/me")).status()).toBe(401);
  expect((await page.request.post("/api/queue/join")).status()).toBe(401);
  expect((await page.request.post("/api/livekit/token", { data: { mode: "spectator" } })).status()).toBe(401);
  expect((await page.request.get("/api/host/me")).status()).toBe(401);
  expect((await page.request.post("/api/host/kick")).status()).toBe(401);
  // A logged-in candidate still cannot use host APIs
  const c = await newCandidate(page.context().browser()!, "Sneaky");
  expect((await c.page.request.post("/api/host/kick")).status()).toBe(401);
  expect((await c.page.request.get("/api/host/history")).status()).toBe(401);
  await c.ctx.close();
});

test("registration needs the staff code; magic link logs in; consent before first join", async ({ browser }) => {
  const host = await newHost(browser);
  await resetSlot(host.page, { registrationCode: "STAFF123" });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const email = `reg${Date.now()}@example.com`;

  await page.goto("/register");
  await page.fill("input[name=name]", "Riya Sharma");
  await page.fill("input[name=email]", email);
  await page.fill("input[name=code]", "WRONG");
  await page.getByRole("button", { name: "Register" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Wrong registration code");

  await page.fill("input[name=code]", "staff123"); // case-insensitive
  await page.getByRole("button", { name: "Register" }).click();
  await expect(page.getByTestId("registered")).toBeVisible();
  await expect(page.getByTestId("registered")).toContainText(/C-\d{4,}/);

  // Duplicate email refused
  const dup = await page.request.post("/api/candidates/register", { data: { name: "X Y", email, code: "STAFF123" } });
  expect(dup.status()).toBe(409);

  const { link } = await (await page.request.get(`/api/dev/last-link?email=${encodeURIComponent(email)}`)).json();
  expect(link).toContain("/login/verify?token=");
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ""));
  await page.getByTestId("verify-btn").click();
  await expect(page).toHaveURL(/\/lobby$/);

  // Link is single-use
  const token = new URL(link).searchParams.get("token");
  expect((await page.request.post("/api/auth/verify", { data: { token } })).status()).toBe(400);

  // Consent first
  expect((await page.request.post("/api/queue/join")).status()).toBe(403);
  await page.getByTestId("consent-btn").click();
  await page.getByTestId("join-btn").click();
  await expect(page.getByTestId("reserved")).toBeVisible();
  await ctx.close();
});

test("closed registration and approval mode", async ({ browser }) => {
  const host = await newHost(browser);
  await resetSlot(host.page, { registrationCode: "" });
  const r1 = await host.page.request.post("/api/candidates/register", { data: { name: "Closed Out", email: `c${Date.now()}@example.com`, code: "ANY" } });
  expect(r1.status()).toBe(403);

  await resetSlot(host.page, { registrationCode: "OPEN1", requireApproval: true });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const email = `appr${Date.now()}@example.com`;
  expect((await page.request.post("/api/candidates/register", { data: { name: "Needs Approval", email, code: "OPEN1" } })).ok()).toBeTruthy();
  const { link } = await (await page.request.get(`/api/dev/last-link?email=${encodeURIComponent(email)}`)).json();
  await page.request.post("/api/auth/verify", { data: { token: new URL(link).searchParams.get("token") } });
  await page.request.post("/api/consent");
  expect((await page.request.post("/api/queue/join")).status()).toBe(403);
  const { candidates } = await (await host.page.request.get(`/api/host/candidates?q=${encodeURIComponent(email)}`)).json();
  expect(candidates[0].status).toBe("PENDING_APPROVAL");
  await host.page.request.post("/api/host/approve", { data: { candidateId: candidates[0].id } });
  expect((await page.request.post("/api/queue/join")).ok()).toBeTruthy();
  await resetSlot(host.page, { requireApproval: false, registrationCode: "STAFF123" });
  await ctx.close();
});

test("a banned candidate cannot join and is removed from the queue", async ({ browser }) => {
  const host = await newHost(browser);
  await resetSlot(host.page);
  const a = await newCandidate(browser, "Holder");
  const b = await newCandidate(browser, "Trouble");
  await a.page.request.post("/api/queue/join");
  await b.page.goto("/lobby");
  await b.page.getByTestId("join-btn").click();
  await expect(b.page.getByTestId("position")).toHaveText("1st");

  await host.page.request.post("/api/host/ban", { data: { candidateId: b.id } });
  await expect(b.page.getByText("Account blocked")).toBeVisible();
  expect((await b.page.request.post("/api/queue/join")).status()).toBe(403);
  expect((await b.page.request.post("/api/livekit/token", { data: { mode: "spectator" } })).status()).toBe(403);
  const me = await (await host.page.request.get("/api/host/me")).json();
  expect(me.state.queue).toHaveLength(0);

  await host.page.request.post("/api/host/unban", { data: { candidateId: b.id } });
  expect((await b.page.request.post("/api/queue/join")).ok()).toBeTruthy();
  await a.ctx.close();
  await b.ctx.close();
});

test("candidate tokens cannot publish unless that candidate is active", async ({ browser }) => {
  const host = await newHost(browser);
  await resetSlot(host.page);
  const a = await newCandidate(browser, "Active One");
  const b = await newCandidate(browser, "Waiting One");
  await a.page.request.post("/api/queue/join");
  await b.page.request.post("/api/queue/join");

  // Reserved but not ready yet -> no publishing token
  expect((await a.page.request.post("/api/livekit/token", { data: { mode: "player" } })).status()).toBe(403);
  // Queued -> no publishing token, spectator token cannot publish
  expect((await b.page.request.post("/api/livekit/token", { data: { mode: "player" } })).status()).toBe(403);
  const spec = await (await b.page.request.post("/api/livekit/token", { data: { mode: "spectator" } })).json();
  expect(decodeJwt(spec.token).video).toMatchObject({ canPublish: false, canPublishData: false, hidden: true });

  await a.page.request.post("/api/slot/ready");
  const player = await (await a.page.request.post("/api/livekit/token", { data: { mode: "player" } })).json();
  const grant = decodeJwt(player.token).video as { canPublish: boolean; canPublishSources: string[] };
  expect(grant.canPublish).toBe(true);
  expect(grant.canPublishSources.sort()).toEqual(["camera", "microphone"]);
  const exp = decodeJwt(player.token).exp! - Math.floor(Date.now() / 1000);
  expect(exp).toBeGreaterThan(4 * 60);
  expect(exp).toBeLessThanOrEqual(15 * 60);

  await host.page.request.post("/api/host/end-session");
  expect((await a.page.request.post("/api/livekit/token", { data: { mode: "player" } })).status()).toBe(403);
  await a.ctx.close();
  await b.ctx.close();
});

test("host logs in with password", async ({ page }) => {
  await page.goto("/host/login");
  await page.fill("input[name=email]", process.env.HOST_EMAIL ?? "host@example.com");
  await page.fill("input[name=password]", "definitely-wrong");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Wrong email or password");
  await page.fill("input[name=password]", process.env.HOST_PASSWORD ?? "change-me");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/host$/);
  await expect(page.getByTestId("slot-panel")).toBeVisible();
});
