import { expect, type Page, test } from "@playwright/test";

/** Answers `path` with the server's error shape, so no real failure is needed. */
function failRoute(page: Page, path: string, status: number, code: string) {
  const body = JSON.stringify({ message: code, code });
  return page.route(`**${path}`, (route) =>
    route.fulfill({ status, contentType: "application/json", body })
  );
}

test("a failed logout shows its error in the toast", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Email").fill(`e2e-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");

  await failRoute(page, "/api/auth/logout", 500, "internal");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();

  const toast = page.getByRole("region", { name: /Notifications/ }).locator("[data-sonner-toast]");
  await expect(toast).toHaveText("Something went wrong. Try again in a moment.");
});

test("a failed login shows inline, not as a toast", async ({ page }) => {
  await failRoute(page, "/api/auth/login", 401, "bad_credentials");
  await page.goto("/login");
  await page.getByLabel("Email").fill("nobody@example.com");
  await page.getByLabel("Password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Log in" }).click();

  await expect(page.locator("form").getByRole("alert")).toHaveText("Wrong email or password.");
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
});
