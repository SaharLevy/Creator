import { expect, type Page, test } from "@playwright/test";

/**
 * Registers a new account and lands on the home page. A fresh email per
 * run, so the test never depends on a seeded user's password.
 */
async function signUp(page: Page) {
  await page.goto("/register");
  await page.getByLabel("Email").fill(`e2e-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");
}

/**
 * Works on any database: with live templates it shows rows, with none the
 * empty message. Either way the gallery loaded instead of an error.
 */
test("a signed-in user lands on the gallery", async ({ page }) => {
  await signUp(page);
  await expect(page.getByRole("link", { name: "Browse" })).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("heading", { level: 2 }).first().or(page.getByText("No templates yet"))
  ).toBeVisible();
});
