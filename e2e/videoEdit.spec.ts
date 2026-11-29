import { expect, type Page, test } from "@playwright/test";

const API = "http://localhost:4000";
const PROJECT_ID = "6ac66f1a11811656bac1b201";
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
 * The free/paid split on the edit form. A new font goes to the free
 * overlay route; a changed painted-in answer turns the button into the paid
 * one, which sends the new look along with it. The live template gets a
 * painted-in field added, since none of the real ones has one yet.
 */
test("a look change is free, and a painted-in change is the paid render", async ({
  page,
  request,
}) => {
  const [live] = await (await request.get(`${API}/api/templates`)).json();
  const template = {
    ...live,
    fieldSchema: [
      ...live.fieldSchema,
      {
        key: "note",
        label: "The note",
        kind: "diegetic",
        inputType: "text",
        maxLength: 12,
        required: false,
      },
    ],
  };
  const project = {
    _id: PROJECT_ID,
    userId: "6ac66f1a11811656bac1e201",
    templateId: template._id,
    templateVersion: template.version,
    characterIds: ["6ac66f1a11811656bac1c201"],
    fieldValues: { name: "Dana", note: "DEAR SANTA" },
    overlayConfig: { font: "playfair", color: "#F4F1EA", position: "lower-third", showAt: 2 },
    posterUrl: `${API}/e2e/poster.jpg`,
    videoUrl: `${API}/e2e/video.mp4`,
    shareSlug: "e2e-edit-share",
    status: "complete",
    failureCode: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
  const sent: { url: string; body: unknown }[] = [];

  await register(page);
  await page.route(/\/api\/templates(\?|$)/, (r) => r.fulfill(json([template])));
  await page.route("**/api/auth/me", async (r) => {
    const me = await (await r.fetch()).json();
    return r.fulfill(json({ ...me, creditBalance: 50 }));
  });
  await page.route(`**/api/projects/${PROJECT_ID}`, (r) => r.fulfill(json(project)));
  await page.route(new RegExp(`/api/projects/${PROJECT_ID}/(overlay|render)$`), (r) => {
    sent.push({ url: r.request().url(), body: r.request().postDataJSON() });
    return r.fulfill(json({ message: "", code: "render_in_progress" }, 409));
  });

  await page.goto(`/videos/${PROJECT_ID}`);
  const free = page.getByRole("button", { name: "Save changes · free" });
  await expect(free).toBeDisabled();
  await page.getByText("Script", { exact: true }).click();
  await expect(free).toBeEnabled();
  await free.click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].url).toMatch(/\/overlay$/);
  expect(sent[0].body).toMatchObject({
    overlayConfig: { font: "great-vibes", showAt: 2 },
    fieldValues: { name: "Dana", note: "DEAR SANTA" },
  });

  await page.getByLabel("The note").fill("DEAR ELF");
  const paid = page.getByRole("button", { name: `Make a new video · ${template.costCredits}` });
  await expect(paid).toBeEnabled();
  await paid.click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].url).toMatch(/\/render$/);
  expect(sent[1].body).toMatchObject({
    fieldValues: { note: "DEAR ELF" },
    overlayConfig: { font: "great-vibes" },
  });

  await page.getByRole("button", { name: "Keep the old words" }).click();
  await expect(free).toBeVisible();
});
