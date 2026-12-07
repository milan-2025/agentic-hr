import { expect, type Page } from "@playwright/test";

export const DEMO_SLUG = "demo-motors";
export const DEMO_PASSWORD = process.env.SEED_PASSWORD || "demo-password-123";

export const LOGINS = {
  owner: "owner@demo-motors.test",
  hr: "hr@demo-motors.test",
  employee: "aman@demo-motors.test",
} as const;

export async function login(page: Page, email: string, password = DEMO_PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click(); // waits until enabled (hydrated)
}

/** Desktop sidebar appears at Tailwind's `lg` breakpoint (1024px). */
export function isDesktop(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) >= 1024;
}

/** Nothing may scroll sideways at any width (CLAUDE.md §7). */
export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}
