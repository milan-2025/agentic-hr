import { describe, expect, it } from "vitest";
import { slugify, slugSchema } from "@/lib/tenant/slug";

describe("slugify", () => {
  it.each([
    ["Sharma Motors Pvt. Ltd.", "sharma-motors-pvt-ltd"],
    ["  Hero  Bikes — Ludhiana ", "hero-bikes-ludhiana"],
    ["A&B Auto", "a-and-b-auto"],
    ["Café Résumé", "cafe-resume"],
  ])("%s → %s", (input, out) => {
    expect(slugify(input)).toBe(out);
  });

  it("never ends with a dash after truncation", () => {
    const s = slugify("a".repeat(39) + " b");
    expect(s.length).toBeLessThanOrEqual(40);
    expect(s.endsWith("-")).toBe(false);
  });
});

describe("slugSchema", () => {
  it("accepts a normal slug", () => {
    expect(slugSchema.parse("sharma-motors")).toBe("sharma-motors");
  });
  it("rejects reserved route names", () => {
    for (const s of ["login", "api", "home", "onboarding", "invite", "me"]) {
      expect(slugSchema.safeParse(s).success).toBe(false);
    }
  });
  it("rejects bad characters and double dashes", () => {
    expect(slugSchema.safeParse("sharma_motors").success).toBe(false);
    expect(slugSchema.safeParse("sharma--motors").success).toBe(false);
    expect(slugSchema.safeParse("-sharma").success).toBe(false);
  });
});
