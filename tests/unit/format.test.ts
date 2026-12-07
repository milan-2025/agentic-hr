import { describe, expect, it } from "vitest";
import { formatDate, formatDisplay } from "@/lib/format";

describe("formatDisplay (Indian formatting)", () => {
  it("formats paise as ₹ with lakh grouping and 2 decimals", () => {
    // 1,23,456.78 rupees = 12345678 paise
    expect(formatDisplay(12345678, "paise")).toBe("₹1,23,456.78");
  });
  it("formats whole rupees without decimals", () => {
    expect(formatDisplay(12345600, "paise-whole")).toBe("₹1,23,456");
  });
  it("formats plain numbers with Indian grouping", () => {
    expect(formatDisplay(1234567, "number")).toBe("12,34,567");
  });
});

describe("formatDate", () => {
  it("uses DD MMM YYYY in Asia/Kolkata", () => {
    // 2026-12-06T20:00Z is already 7 Dec in IST (+05:30)
    expect(formatDate(new Date("2026-12-06T20:00:00Z"))).toBe("07 Dec 2026");
  });
});
