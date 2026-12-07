import { describe, expect, it } from "vitest";
import { isUndeliverable, parseSender } from "@/lib/email/send";

describe("parseSender (EMAIL_FROM → Brevo sender)", () => {
  it("parses a display name and address", () => {
    expect(parseSender("AgenticHR <no-reply@agentichr.in>")).toEqual({
      name: "AgenticHR",
      email: "no-reply@agentichr.in",
    });
  });
  it("handles a quoted display name", () => {
    expect(parseSender('"Sharma Motors HR" <hr@sharma.in>')).toEqual({
      name: "Sharma Motors HR",
      email: "hr@sharma.in",
    });
  });
  it("accepts a bare address", () => {
    expect(parseSender("hr@sharma.in")).toEqual({ email: "hr@sharma.in" });
  });
  it("accepts angle brackets without a name", () => {
    expect(parseSender("<hr@sharma.in>")).toEqual({ email: "hr@sharma.in" });
  });
});

describe("isUndeliverable (reserved test domains are never sent)", () => {
  it("skips .test/.example/.invalid/.localhost and example.com", () => {
    for (const a of [
      "aman@demo-motors.test",
      "x@foo.example",
      "x@bad.invalid",
      "x@localhost",
      "x@example.com",
      "X@EXAMPLE.ORG",
    ]) {
      expect(isUndeliverable(a), a).toBe(true);
    }
  });
  it("sends to real domains", () => {
    for (const a of ["hr@sharma.in", "a@gmail.com", "a@mytest.in", "a@example-motors.com"]) {
      expect(isUndeliverable(a), a).toBe(false);
    }
  });
});
