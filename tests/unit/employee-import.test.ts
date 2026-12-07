import { describe, expect, it } from "vitest";
import {
  autoMap,
  cellToText,
  excelSerialToIso,
  IMPORT_FIELDS,
  parseIndianDate,
  validateImportRow,
} from "@/lib/employees/import";

describe("autoMap (guess columns from header names)", () => {
  it("matches our own template headers exactly", () => {
    const headers = IMPORT_FIELDS.filter((f) => f.key !== "fullName").map((f) => f.label);
    const map = autoMap(headers);
    headers.forEach((h, i) => {
      const field = IMPORT_FIELDS.find((f) => f.label === h)!.key;
      expect(map[field], h).toBe(i);
    });
  });

  it("understands common Indian HR spreadsheet headers", () => {
    const map = autoMap([
      "Sr No",
      "Emp Code",
      "Name",
      "DOJ",
      "Mobile No.",
      "Dept",
      "PAN No",
      "A/C No",
      "IFSC Code",
      "Reporting Manager",
    ]);
    expect(map).toMatchObject({
      employeeCode: 1,
      fullName: 2,
      dateOfJoining: 3,
      phone: 4,
      department: 5,
      pan: 6,
      bankAccount: 7,
      ifsc: 8,
      manager: 9,
    });
    expect(map.firstName).toBeUndefined();
  });

  it("never maps one column to two fields", () => {
    const map = autoMap(["Name", "Name"]);
    expect(Object.values(map)).toEqual([0]);
  });
});

describe("dates", () => {
  it("reads Indian day-first dates in common formats", () => {
    expect(parseIndianDate("15/03/2026")).toBe("2026-03-15");
    expect(parseIndianDate("5-3-2026")).toBe("2026-03-05");
    expect(parseIndianDate("05.03.26")).toBe("2026-03-05");
    expect(parseIndianDate("15-Mar-2026")).toBe("2026-03-15");
    expect(parseIndianDate("15 Sept 2026")).toBe("2026-09-15");
    expect(parseIndianDate("1 january 1998")).toBe("1998-01-01");
    expect(parseIndianDate("2026-03-15")).toBe("2026-03-15");
  });

  it("rejects impossible dates instead of guessing", () => {
    expect(parseIndianDate("31/02/2026")).toBeNull(); // no 31 Feb
    expect(parseIndianDate("03/15/2026")).toBeNull(); // US month-first: month 15
    expect(parseIndianDate("15 Foo 2026")).toBeNull();
    expect(parseIndianDate("yesterday")).toBeNull();
  });

  it("converts Excel date serial numbers", () => {
    // 45000 days after 1899-12-30 = 15 Mar 2023 (checked in Excel)
    expect(excelSerialToIso(45000)).toBe("2023-03-15");
    expect(excelSerialToIso(46096.75)).toBe("2026-03-15"); // time of day ignored
    expect(cellToText("dateOfJoining", 45000)).toBe("2023-03-15");
    expect(excelSerialToIso(-1)).toBeNull();
  });
});

describe("cellToText (runs in the browser before upload)", () => {
  it("keeps only the last 4 digits of a full Aadhaar, so it never leaves the device", () => {
    expect(cellToText("aadhaarLast4", "1234 5678 9012")).toBe("9012");
    expect(cellToText("aadhaarLast4", "XXXX-XXXX-4321")).toBe("4321");
    expect(cellToText("aadhaarLast4", 123456789012)).toBe("9012"); // number cell too
    expect(cellToText("aadhaarLast4", "")).toBe("");
  });

  it("flags long numbers Excel has already rounded", () => {
    expect(cellToText("bankAccount", 50100123456789)).toBe("50100123456789"); // 14 digits: safe
    expect(cellToText("bankAccount", 1234567890123456)).toBe("#PRECISION"); // 16 digits: rounded
    expect(cellToText("bankAccount", "1234567890123456")).toBe("1234567890123456"); // text: fine
  });
});

describe("validateImportRow", () => {
  const base = { fullName: "Aman Singh Gill", dateOfJoining: "01/04/2026" };

  it("splits a full name and applies defaults", () => {
    const { row, issues } = validateImportRow(base);
    expect(issues).toEqual([]);
    expect(row).toMatchObject({
      firstName: "Aman",
      lastName: "Singh Gill",
      dateOfJoining: "2026-04-01",
      employmentType: "full_time",
      status: "active",
      taxRegime: "new",
      employeeCode: null,
      bank: null,
    });
  });

  it("accepts labels and common words for choices", () => {
    const { row } = validateImportRow({
      ...base,
      employmentType: "Permanent",
      status: "On notice",
      gender: "M",
      taxRegime: "Old",
      employeeCode: "dm-0100",
    });
    expect(row).toMatchObject({
      employmentType: "full_time",
      status: "notice",
      gender: "male",
      taxRegime: "old",
      employeeCode: "DM-0100",
    });
  });

  it("cleans IDs and defaults the account holder to the employee's name", () => {
    const { row } = validateImportRow({
      ...base,
      pan: "abcde 1234 f",
      phone: "+91 98765 43210",
      bankAccount: "5010 0123 4567 89",
      ifsc: "hdfc0001234",
    });
    expect(row?.pan).toBe("ABCDE1234F");
    expect(row?.phone).toBe("9876543210");
    expect(row?.bank).toEqual({
      accountNumber: "50100123456789",
      ifsc: "HDFC0001234",
      holderName: "Aman Singh Gill",
      bankName: null,
    });
  });

  it("reports every problem on the row, by field", () => {
    const { row, issues } = validateImportRow({
      fullName: "",
      dateOfJoining: "31/02/2026",
      pan: "ABC",
      ifsc: "HDFC0001234",
      status: "Exited",
      bankAccount: "#PRECISION",
    });
    expect(row).toBeNull();
    expect(issues.map((i) => i.field).sort()).toEqual(
      ["bankAccount", "dateOfJoining", "firstName", "pan", "status"].sort(),
    );
  });

  it("requires the joining date and both bank parts", () => {
    expect(validateImportRow({ fullName: "A" }).issues).toEqual([
      { field: "dateOfJoining", message: "Date of joining is required" },
    ]);
    expect(validateImportRow({ ...base, ifsc: "HDFC0001234" }).issues[0]?.field).toBe(
      "bankAccount",
    );
  });
});
