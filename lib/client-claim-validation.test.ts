import { describe, expect, it } from "vitest";
import { CLAIM_LINK_LIFETIME_HOURS, claimUpdateErrorMessage, validateClaimEmail, validateNewPassword } from "./client-claim";

describe("claim link lifetime", () => {
  it("works until they sign in (ten years: the column needs a date)", () => {
    expect(CLAIM_LINK_LIFETIME_HOURS).toBe(24 * 365 * 10);
  });
});

describe("validateClaimEmail", () => {
  it("accepts a matching, well-formed pair (case and spaces ignored)", () => {
    expect(validateClaimEmail(" Sam@Example.com ", "sam@example.com")).toBeNull();
  });
  it("rejects a malformed address", () => {
    expect(validateClaimEmail("sam@", "sam@")).toMatch(/Enter your email/);
    expect(validateClaimEmail("", "")).toMatch(/Enter your email/);
  });
  it("rejects a typo between the two entries", () => {
    expect(validateClaimEmail("sam@example.com", "sam@exmaple.com")).toMatch(/don't match/);
  });
});

describe("validateNewPassword", () => {
  it("needs at least 6 characters", () => {
    expect(validateNewPassword("12345")).not.toBeNull();
    expect(validateNewPassword("123456")).toBeNull();
  });
});

describe("claimUpdateErrorMessage", () => {
  it("names a reused password", () => {
    expect(claimUpdateErrorMessage({ code: "same_password", message: "New password should be different from the old password." })).toMatch(/already have/);
  });
  it("names a breached password", () => {
    expect(claimUpdateErrorMessage({ code: "weak_password", message: "Password is known to be weak and easy to guess, please choose a different one." })).toMatch(/data breach/);
  });
  it("names a character rule", () => {
    expect(claimUpdateErrorMessage({ code: "weak_password", message: "Password should contain at least one character of each: abc, ABC, 123" })).toMatch(/mix of characters/);
  });
  it("names a rate limit", () => {
    expect(claimUpdateErrorMessage({ code: "over_request_rate_limit", message: "" })).toMatch(/Too many tries/);
  });
  it("returns null when the reason is unknown", () => {
    expect(claimUpdateErrorMessage({ code: "unexpected_failure", message: "Error updating user" })).toBeNull();
    expect(claimUpdateErrorMessage({ message: "Error updating user" })).toBeNull();
  });
});
