import { describe, expect, it } from "vitest";
import { defaultCodePrefix, formatEmployeeCode } from "@/lib/employees/code";
import { employeeBankSchema, employeeJobSchema, isoDateSchema } from "@/lib/employees/schema";
import {
  aadhaarLast4Schema,
  ifscSchema,
  mobileSchema,
  panSchema,
  uanSchema,
} from "@/lib/india/ids";

describe("Indian ID formats", () => {
  it("normalises and validates PAN", () => {
    expect(panSchema.parse(" abcpe 1234 f ")).toBe("ABCPE1234F");
    expect(panSchema.safeParse("ABCPE12345").success).toBe(false);
  });

  it("validates IFSC (5th character is zero)", () => {
    expect(ifscSchema.parse("hdfc0001234")).toBe("HDFC0001234");
    expect(ifscSchema.safeParse("HDFC1001234").success).toBe(false);
  });

  it("validates UAN as 12 digits", () => {
    expect(uanSchema.parse("1012 3456 7890")).toBe("101234567890");
    expect(uanSchema.safeParse("12345").success).toBe(false);
  });

  it("accepts mobiles with +91 / 0 prefixes", () => {
    expect(mobileSchema.parse("+91 98765 43210")).toBe("9876543210");
    expect(mobileSchema.parse("09876543210")).toBe("9876543210");
    expect(mobileSchema.safeParse("5876543210").success).toBe(false);
  });

  it("only ever accepts the last 4 digits of Aadhaar", () => {
    expect(aadhaarLast4Schema.parse("1234")).toBe("1234");
    expect(aadhaarLast4Schema.safeParse("123412341234").success).toBe(false);
  });
});

describe("employee codes", () => {
  it("builds a prefix from the company name, ignoring Pvt/Ltd", () => {
    expect(defaultCodePrefix("Demo Motors")).toBe("DM");
    expect(defaultCodePrefix("Sharma Motors Pvt. Ltd.")).toBe("SM");
    expect(defaultCodePrefix("Gill & Sons Auto Agency")).toBe("GSAA");
    expect(defaultCodePrefix("Zoom")).toBe("EMP");
  });

  it("pads the number", () => {
    expect(formatEmployeeCode("DM", 7)).toBe("DM-0007");
    expect(formatEmployeeCode("DM", 12345)).toBe("DM-12345");
    expect(() => formatEmployeeCode("DM", 0)).toThrow();
  });
});

describe("employee schemas", () => {
  it("rejects impossible dates", () => {
    expect(isoDateSchema.safeParse("2026-02-30").success).toBe(false);
    expect(isoDateSchema.safeParse("2026-02-28").success).toBe(true);
    expect(isoDateSchema.safeParse("28/02/2026").success).toBe(false);
  });

  it("treats blank optional form fields as not given", () => {
    const r = employeeJobSchema.parse({
      firstName: "Aman",
      lastName: "",
      employeeCode: "",
      dateOfJoining: "2026-04-01",
      branchId: "",
      phone: "",
    });
    expect(r.employeeCode).toBeUndefined();
    expect(r.branchId).toBeUndefined();
    expect(r.phone).toBeUndefined();
    expect(r.status).toBe("active");
  });

  it("requires the bank account number twice, matching", () => {
    const base = { holderName: "Aman Gill", ifsc: "HDFC0001234", accountNumber: "123456789012" };
    expect(
      employeeBankSchema.safeParse({ ...base, confirmAccountNumber: "123456789012" }).success,
    ).toBe(true);
    const bad = employeeBankSchema.safeParse({ ...base, confirmAccountNumber: "123456789013" });
    expect(bad.success).toBe(false);
  });
});
