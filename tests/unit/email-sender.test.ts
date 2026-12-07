import { describe, expect, it } from "vitest";
import { parseSender } from "@/lib/email/send";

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
