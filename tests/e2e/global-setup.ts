import { execSync } from "node:child_process";
import type { FullConfig } from "@playwright/test";

/** Pages to request once so the dev server compiles them before tests race for them. */
const WARM_UP = [
  "/login",
  "/home",
  "/demo-motors/dashboard",
  "/demo-motors/employees",
  "/demo-motors/employees/000000000000000000000000",
  "/demo-motors/settings/organisation",
  "/demo-motors/settings/members",
  "/demo-motors/me",
  "/demo-motors/me/payslips",
  "/demo-motors/payroll",
];

export default async function globalSetup(config: FullConfig) {
  // Make sure the Demo Motors dealership exists (no-op if it does).
  execSync("pnpm seed", { stdio: "inherit" });

  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) return;
  // Sequential on purpose: a cold dev server compiles one route at a time anyway.
  for (const path of WARM_UP) {
    try {
      await fetch(new URL(path, baseURL), {
        redirect: "manual",
        signal: AbortSignal.timeout(120_000),
      });
    } catch {
      // Warm-up is best effort; the tests themselves will report real failures.
    }
  }
}
