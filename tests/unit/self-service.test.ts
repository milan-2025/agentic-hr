import { describe, expect, it } from "vitest";
import { profileCompleteness } from "@/lib/employees/completeness";
import { istGreeting } from "@/lib/format";
import { formatAddress } from "@/lib/india/address";

const empty = {
  dateOfBirth: null,
  currentAddress: null,
  emergencyContact: null,
  panLast4: null,
  aadhaarLast4: null,
  bankAccountLast4: null,
  documentTypes: [],
};

describe("profileCompleteness", () => {
  it("starts at 0% with every item missing", () => {
    const r = profileCompleteness(empty);
    expect(r.percent).toBe(0);
    expect(r.items.every((i) => !i.done)).toBe(true);
  });

  it("splits what the employee adds from what HR adds (pay details)", () => {
    const by = Object.fromEntries(profileCompleteness(empty).items.map((i) => [i.key, i.by]));
    expect(by).toEqual({
      dateOfBirth: "you",
      address: "you",
      emergency: "you",
      photo: "you",
      pan: "hr",
      aadhaar: "hr",
      bank: "hr",
    });
  });

  it("needs both parts of an address and an emergency contact", () => {
    const r = profileCompleteness({
      ...empty,
      currentAddress: { line1: "12 Model Town", city: null },
      emergencyContact: { name: "Raj", phone: null },
    });
    expect(r.items.find((i) => i.key === "address")!.done).toBe(false);
    expect(r.items.find((i) => i.key === "emergency")!.done).toBe(false);
  });

  it("rounds the percentage (4 of 7 = 57%) and reaches 100%", () => {
    const four = profileCompleteness({
      ...empty,
      dateOfBirth: "1997-03-15",
      currentAddress: { line1: "12 Model Town", city: "Ludhiana" },
      emergencyContact: { name: "Raj", phone: "9876543210" },
      documentTypes: ["photo", "pan_card"],
    });
    expect(four.percent).toBe(57);
    const all = profileCompleteness({
      dateOfBirth: "1997-03-15",
      currentAddress: { line1: "12 Model Town", city: "Ludhiana" },
      emergencyContact: { name: "Raj", phone: "9876543210" },
      panLast4: "234F",
      aadhaarLast4: "4321",
      bankAccountLast4: "6789",
      documentTypes: ["photo"],
    });
    expect(all.percent).toBe(100);
  });
});

describe("istGreeting (by the clock in India, whatever the server's time zone)", () => {
  // IST = UTC + 5:30
  it.each([
    ["2026-12-08T00:30:00Z", "Good morning"], // 06:00 IST
    ["2026-12-08T06:29:00Z", "Good morning"], // 11:59 IST
    ["2026-12-08T06:30:00Z", "Good afternoon"], // 12:00 IST
    ["2026-12-08T11:30:00Z", "Good evening"], // 17:00 IST
    ["2026-12-07T20:00:00Z", "Good evening"], // 01:30 IST
  ])("%s → %s", (iso, expected) => {
    expect(istGreeting(new Date(iso))).toBe(expected);
  });
});

describe("formatAddress", () => {
  it("joins the filled parts with the full state name", () => {
    expect(
      formatAddress({
        line1: "12 Model Town",
        line2: null,
        city: "Ludhiana",
        state: "PB",
        pincode: "141002",
      }),
    ).toBe("12 Model Town, Ludhiana, Punjab, 141002");
  });
  it("returns null when there's nothing useful", () => {
    expect(formatAddress(null)).toBeNull();
    expect(formatAddress({ state: "PB", pincode: "141002" })).toBeNull();
  });
});
