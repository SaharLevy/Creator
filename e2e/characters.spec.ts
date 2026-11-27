import { expect, test } from "@playwright/test";

/** A new account has no characters, so the page explains how to add the first one. */
test("a new user finds the characters explainer from the header", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Email").fill(`e2e-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");

  await page.getByRole("link", { name: "Characters" }).click();
  await expect(page).toHaveURL("/characters");
  await expect(page.getByRole("heading", { name: "Start with yourself" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add yourself" })).toHaveAttribute(
    "href",
    "/characters/new"
  );
});
