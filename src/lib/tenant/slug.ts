import { z } from "zod";

/** Top-level paths a company slug must never shadow (companies live at /<slug>/...). */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "about",
  "admin",
  "api",
  "app",
  "auth",
  "billing",
  "blog",
  "careers",
  "contact",
  "dashboard",
  "docs",
  "forgot-password",
  "help",
  "home",
  "invite",
  "jobs",
  "legal",
  "login",
  "logout",
  "me",
  "new",
  "onboarding",
  "pricing",
  "privacy",
  "public",
  "reset-password",
  "settings",
  "signup",
  "static",
  "status",
  "support",
  "terms",
  "verify-email",
  "www",
]);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Use at least 3 characters")
  .max(40, "Use at most 40 characters")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single dashes")
  .refine((s) => !RESERVED_SLUGS.has(s), "This name is reserved. Try another.");

/** "Sharma Motors Pvt. Ltd." → "sharma-motors-pvt-ltd" */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}
