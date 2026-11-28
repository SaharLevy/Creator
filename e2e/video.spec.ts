import { expect, type Page, test } from "@playwright/test";

const API = "http://localhost:4000";
const PROJECT_ID = "6ac66f1a11811656bac1b101";
const NOW = new Date().toISOString();
const LATER = new Date(Date.now() + 1000).toISOString();

async function register(page: Page) {
  await page.goto("/register");
  await page.getByLabel("Email").fill(`e2e-${crypto.randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");
}

function json(body: unknown) {
  return { status: 200, contentType: "application/json", body: JSON.stringify(body) };
}

/**
 * The happy path: My videos opens a video on its own page. A change being
 * made hides the player behind the poster; when it lands the new file plays
 * and the balance is read again for a refund. Projects are mocked; the
 * template is a real live one.
 */
test("a video opens on its own page and shows the new file once a change lands", async ({
  page,
  request,
}) => {
  const [template] = await (await request.get(`${API}/api/templates`)).json();
  const rendering = {
    _id: PROJECT_ID,
    userId: "6ac66f1a11811656bac1e101",
    templateId: template._id,
    templateVersion: template.version,
    characterIds: ["6ac66f1a11811656bac1c101"],
    fieldValues: { name: "Dana" },
    overlayConfig: null,
    posterUrl: `${API}/e2e/poster.jpg`,
    videoUrl: `${API}/e2e/old.mp4`,
    shareSlug: "e2e-video-share",
    status: "rendering",
    failureCode: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
  const ready = {
    ...rendering,
    status: "complete",
    videoUrl: `${API}/e2e/new.mp4`,
    updatedAt: LATER,
  };
  let landed = false;
  let balanceReads = 0;

  await register(page);
  await page.route(/\/api\/projects\?/, (r) => r.fulfill(json([rendering])));
  await page.route(`**/api/projects/${PROJECT_ID}`, (r) => {
    const body = landed ? ready : rendering;
    landed = true;
    return r.fulfill(json(body));
  });
  page.on("request", (req) => {
    if (landed && req.url().endsWith("/api/auth/me")) balanceReads++;
  });

  await page.goto("/videos");
  await page.getByRole("link", { name: template.title, exact: true }).click();
  await expect(page).toHaveURL(`/videos/${PROJECT_ID}`);
  await expect(page.getByText("Making your change")).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0);
  await expect(page.getByLabel("Share link")).toHaveValue(/\/s\/e2e-video-share$/);
  await expect(page.getByRole("link", { name: "Download" })).toHaveAttribute(
    "href",
    new RegExp(`/api/projects/${PROJECT_ID}/download$`)
  );

  const before = balanceReads;
  await expect(page.locator("video")).toHaveAttribute("src", ready.videoUrl, { timeout: 10_000 });
  await expect.poll(() => balanceReads).toBeGreaterThan(before);
});
