import { describe, expect, it } from "vitest";
import { formatDate, formatDisplay, formatIsoDate } from "@/lib/format";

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

describe("three-letter months", () => {
  it("uses Sep, not Intl's Sept", () => {
    expect(formatDate(new Date("2026-09-02T06:00:00Z"))).toBe("02 Sep 2026");
    expect(formatIsoDate("2018-09-02")).toBe("02 Sep 2018");
  });

  it("formats calendar dates without time-zone shifts", () => {
    expect(formatIsoDate("2026-04-01")).toBe("01 Apr 2026");
    expect(formatIsoDate("2026-12-31")).toBe("31 Dec 2026");
    expect(formatIsoDate(null)).toBe("—");
  });
});
