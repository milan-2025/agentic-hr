import { execSync } from "node:child_process";

/** Make sure the Demo Motors dealership exists (no-op if it does). */
export default function globalSetup() {
  execSync("pnpm seed", { stdio: "inherit" });
}
