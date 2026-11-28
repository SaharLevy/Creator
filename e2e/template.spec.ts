import { expect, test } from "@playwright/test";

/**
 * A new account has no characters, so the template page asks for one first
 * and the paid button stays off. Needs at least one live template.
 */
test("a new user opens a template and is asked to make a character first", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Email").fill(`e2e-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");

  const card = page.locator('a[href^="/templates/"]').first();
  const href = await card.getAttribute("href");
  await card.click();
  await expect(page).toHaveURL(href ?? "/templates/");

  await expect(page.getByText("Who is in it")).toBeVisible();
  await expect(page.getByText("Make a character first")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Make my video/ })).toBeDisabled();
});
