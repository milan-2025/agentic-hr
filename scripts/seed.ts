/**
 * Seeds the "Demo Motors" dealership for local development.
 *
 *   pnpm seed            create it (no-op if it already exists)
 *   pnpm seed --reset    delete the demo company + demo users, then recreate
 *
 * Password for every demo login: SEED_PASSWORD from .env.local, else "demo-password-123".
 * Refuses to run when NODE_ENV=production.
 */
import mongoose from "mongoose";
import { ROLE_LABELS, type Role } from "@/lib/auth/roles";
import { seedDemoDealership } from "@/server/seed/demo-dealership";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed demo data with NODE_ENV=production.");
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set (.env.local)");
  const reset = process.argv.includes("--reset");
  const password = process.env.SEED_PASSWORD || "demo-password-123";

  await mongoose.connect(uri, { dbName: process.env.MONGODB_DB || "agentichr" });
  try {
    const res = await seedDemoDealership({ password, reset });
    const base = process.env.NEXTAUTH_URL ?? "http://localhost:3000";
    if (res.status === "exists") {
      console.log(`Demo company already exists: ${base}/${res.slug}/dashboard`);
      console.log("Run `pnpm seed --reset` to recreate it.");
      return;
    }
    console.log(`\n✓ Seeded "${res.slug}" with ${res.logins.length} people\n`);
    const shown = new Set<Role>();
    console.log("Log in at", `${base}/login`, "with any of (password:", password + ")");
    for (const l of res.logins) {
      const role = l.role as Role;
      // Show every admin login, and one example per remaining role.
      if (role === "employee" && shown.has(role)) continue;
      shown.add(role);
      console.log(`  ${ROLE_LABELS[role].padEnd(14)} ${l.email.padEnd(32)} ${l.name}`);
    }
    const employees = res.logins.filter((l) => l.role === "employee").length;
    console.log(`  …plus ${employees - 1} more employees (see src/server/seed/demo-data.ts)\n`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
