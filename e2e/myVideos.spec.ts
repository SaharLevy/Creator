import { expect, type Page, test } from "@playwright/test";

const API = "http://localhost:4000";
const PROJECT_ID = "6ac66f1a11811656bac1b001";
const CHARACTER_ID = "6ac66f1a11811656bac1c001";
const PAST_JOB_ID = "6ac66f1a11811656bac1d001";
const NOW = new Date().toISOString();

async function register(page: Page) {
  await page.goto("/register");
  await page.getByLabel("Email").fill(`e2e-${crypto.randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");
}

function json(body: unknown, status = 200) {
  return { status, contentType: "application/json", body: JSON.stringify(body) };
}

/**
 * The money risk: "Try again" on a failed first render must charge the same
 * project again, never create a second one. Projects, character, balance and
 * job are mocked; the template is a real live one.
 */
test("try again on a failed project renders that project, not a new one", async ({
  page,
  request,
}) => {
  const [template] = await (await request.get(`${API}/api/templates`)).json();
  const project = {
    _id: PROJECT_ID,
    userId: "6ac66f1a11811656bac1e001",
    templateId: template._id,
    templateVersion: template.version,
    characterIds: [CHARACTER_ID],
    fieldValues: { name: "Dana" },
    overlayConfig: null,
    posterUrl: null,
    videoUrl: null,
    shareSlug: "e2e-share",
    status: "failed",
    failureCode: "vendor_failed",
    createdAt: NOW,
    updatedAt: NOW,
  };
  const character = {
    _id: CHARACTER_ID,
    userId: project.userId,
    label: "Dana",
    assetIds: [],
    status: "ready",
    generation: 1,
    faceUrl: null,
    consent: { version: "character-consent-v1", wording: "e2e", acceptedAt: NOW },
    deletedAt: null,
    createdAt: NOW,
  };
  const job = (jobId: string, status: string) => ({
    jobId,
    kind: "render",
    status,
    failureCode: status === "failed" ? "vendor_failed" : null,
    startedAt: NOW,
    finishedAt: null,
    createdAt: NOW,
  });

  await register(page);
  const me = await (await page.request.get(`${API}/api/auth/me`)).json();
  await page.route("**/api/auth/me", (r) => r.fulfill(json({ ...me, creditBalance: 100 })));
  await page.route(/\/api\/characters\?/, (r) => r.fulfill(json([character])));
  await page.route(/\/api\/projects\?/, (r) => r.fulfill(json([project])));
  await page.route(`**/api/projects/${PROJECT_ID}`, (r) => r.fulfill(json(project)));
  await page.route(`**/api/projects/${PROJECT_ID}/status`, (r) =>
    r.fulfill(json(job(PAST_JOB_ID, "failed")))
  );
  await page.route(`**/api/projects/${PROJECT_ID}/render`, (r) =>
    r.fulfill(json(job("6ac66f1a11811656bac1d002", "queued"), 202))
  );
  const created: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/api/projects") {
      created.push(req.url());
    }
  });

  await page.goto("/videos");
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page).toHaveURL(`/templates/${template.slug}?project=${PROJECT_ID}`);

  const rendered = page.waitForRequest(
    (req) => req.method() === "POST" && req.url().endsWith(`/api/projects/${PROJECT_ID}/render`)
  );
  await page.getByRole("button", { name: /^Make my video/ }).click();
  await rendered;
  await expect(page.getByRole("dialog", { name: "Making your video" })).toBeVisible();
  expect(created).toEqual([]);
});

test("a new user's My videos shows the empty state", async ({ page }) => {
  await register(page);
  await page.goto("/videos");
  await expect(page.getByText("No videos yet")).toBeVisible();
});
