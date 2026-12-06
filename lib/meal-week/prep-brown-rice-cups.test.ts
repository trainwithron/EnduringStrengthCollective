import { describe, expect, it } from "vitest";
import { boxAmountOf } from "./prep";

// Dec 5 audit: the prep list said "180 g brown rice (1¼ cups)"; cooked brown rice is 195 g a cup (lib/portions.ts householdMeasure), white rice 158 g.
describe("prep box cups for rice", () => {
  it("cooked brown rice uses 195 g a cup", () => {
    expect(boxAmountOf({ name: "Brown Rice", grams: 195, state: "cooked" })).toEqual({ value: 1, unit: "cup", grams: 195 });
    expect(boxAmountOf({ name: "brown rice", grams: 180, state: "cooked" }).value).toBe(1);
    expect(boxAmountOf({ name: "Brown Rice", grams: 60, state: "dry" })).toEqual({ value: 1, unit: "cup", grams: 180 });
  });
  it("white rice keeps 158 g a cup", () => {
    expect(boxAmountOf({ name: "White Rice", grams: 158, state: "cooked" }).value).toBe(1);
    expect(boxAmountOf({ name: "White Rice", grams: 200, state: "cooked" }).value).toBe(1.25);
  });
});
