import { describe, expect, it } from "vitest";
import { checkLines } from "./allergen-check";
import CARRY from "./fixtures/gluten-simple-carryover.json";

// GLUTEN-FREE, THE SIMPLE WAY (Ron, Dec 1). The gluten check relaxes nothing new: no gate, no record relaxations, no new safe phrases. It only learned more words that block
// (gluten, soy, fish and shellfish), "wheat free" stopped being a safe phrase, and more hedge phrases void a label. The meal prompt builds gluten-free meals from foods that are
// gluten-free by nature (lib/ai-meal-slot.ts). Every change is block-only: a mechanical comparison against master over every fixture string, for every allergen and diet,
// finds no line that master blocked and this branch allows.
const celiac = { allergies: ["wheat or gluten"] };
const blocked = (line: string, rules: object = celiac) => checkLines([line], rules as never).some((h) => h.kind === "allergy");
const expectBlocked = (lines: string[], rules: object = celiac) => {
  for (const l of lines) expect(blocked(l, rules), `should be blocked: ${l}`).toBe(true);
};
const expectPass = (lines: string[], rules: object = celiac) => {
  for (const l of lines) expect(blocked(l, rules), `should pass: ${l}`).toBe(false);
};

describe("the earlier rounds' fixtures, carried over", () => {
  // every line of the gf-check-followups rounds and the reviewer's inputs (in1-in9), with the verdict this branch gives ("[allergy] line" checks that allergy, any other line gluten).
  // The relaxation fixtures that used to pass now block; the lines that pass here pass on master too.
  const ALLERGY = /^\[(wheat or gluten|wheat|soy|peanut|dairy|egg|sesame|fish|shellfish|tree nut)\]\s*(.*)$/;
  const verdict = (raw: string) => {
    const m = ALLERGY.exec(raw);
    return blocked(m ? m[2] : raw, { allergies: [m ? m[1] : "wheat or gluten"] });
  };
  it(`${CARRY.block.length} lines are blocked`, () => {
    for (const l of CARRY.block) expect(verdict(l), `should be blocked: ${l}`).toBe(true);
  });
  it(`${CARRY.pass.length} lines pass (as on master)`, () => {
    for (const l of CARRY.pass) expect(verdict(l), `should pass: ${l}`).toBe(false);
  });
});

describe("no relaxations: gluten-free substitutes matched to a record are read in full", () => {
  it("a labelled pasta shape, bun, English muffin, wrap, sourdough bread, noodle or corn tortilla matched to its record is blocked", () => {
    expectBlocked([
      "Gluten-free spaghetti (cooked) (matched: Pasta, gluten free)",
      "Gluten-free penne: 75g (matched: Pasta, gluten-free, corn, dry)",
      "Gluten-free burger bun (matched: Roll, gluten free)",
      "Gluten-free English muffin (matched: Muffin, English)",
      "Gluten-free wrap (matched: Sandwich wrap, NFS)",
      "Gluten-free sourdough bread (matched: Bread, gluten free)",
      "Gluten-free udon (matched: Noodles, udon, gluten free)",
      "Gluten-free soba (matched: Soba noodles, gluten free)",
      "Corn tortillas: 60g (matched: Tortilla, corn)",
      "Tortillas, corn: 2",
      "Gluten-free tamari: 15g (matched: Soy sauce made from soy (tamari))",
      "Gluten-free naan (matched: Naan)",
      "Gluten-free naan (matched: Naan, gluten free)",
      "Gluten-free noodles (matched: Noodles, egg, cooked)",
      "Gluten-free noodles (matched: Noodles, japanese, soba, cooked)",
    ]);
  });
  it("what master passed still passes: a labelled food matched to its own plain record, plain corn tortillas and rice noodles", () => {
    expectPass([
      "Gluten-free bread: 60g (matched: Bread, gluten free)",
      "Gluten-free pasta (cooked): 160g (matched: Pasta, gluten free)",
      "Gluten-free bagel: 70g (matched: Bagel)",
      "2 corn tortillas",
      "Rice noodles (cooked): 180g (matched: Rice noodles, cooked)",
      "White rice (cooked): 150g (matched: Rice, white, cooked, no added fat)",
    ]);
  });
});

describe("the new gluten words (block-only)", () => {
  it("grains and breads by name; couscous, pumpernickel, shoyu, bao, mugi miso, tamari and gochujang are never covered", () => {
    expectBlocked([
      "Couscous: 150g", "Gluten-free couscous: 150g", "Gluten-free cous cous: 150g", "Ptitim: 100g", "Fregola: 100g", "Gluten-free pumpernickel: 60g",
      "Gluten-free bagel: 80g (matched: Bagel, pumpernickel)", "Challah: 1 slice", "Matzo: 1 sheet", "Panettone: 1 slice", "Lavash: 1", "Paratha: 1", "Bialy: 1", "Stollen: 1 slice",
      "Bao bun: 1", "Gluten-free bao: 2", "Pig in a blanket: 1", "Rotini: 75g", "Ziti: 100g", "Farfalle (cooked): 150g", "Elbow macaroni: 100g", "Soba: 150g", "Somen: 100g",
      "Lo mein: 1 cup", "Chicken chow mein", "Udon: 200g", "Ramen: 1 pack", "Egg noodles: 150g",
      "Tamari: 15g", "Gluten-free tamari: 15g", "Tamari (gluten-free soy sauce): 15g", "Gochujang: 15g", "Gluten-free gochujang: 15g", "Shoyu: 15g", "Gluten-free shoyu: 15g",
      "Soya sauce: 15g", "Soysauce: 15g", "Light soy: 1 tbsp", "Dark soy: 1 tbsp", "Ponzu: 15ml", "Doenjang: 15g", "Mugi miso: 15g", "Gluten-free mugi miso: 15g",
    ]);
    // plain miso stays soy only
    expectPass(["Miso paste: 15g", "White miso: 1 tbsp"]);
  });
  it("breaded, battered and flour-thickened foods, wheat seasonings and takeout dishes", () => {
    expectBlocked([
      "Breading: 20g", "Battered fish: 150g", "Gravy: 60ml", "Roux: 1 tbsp", "Bechamel: 100ml", "Béchamel sauce: 100ml", "Stuffing: 100g", "Pork schnitzel", "Chicken nuggets: 6",
      "Chicken tenders: 3", "Beef tenders: 150g", "Fish sticks: 4", "Fish fingers: 4", "Onion rings: 6", "Meatloaf: 150g", "Meatballs: 150g", "Cream of mushroom soup: 1 can",
      "Cream of chicken soup: 1 cup", "Oyster sauce: 1 tbsp", "Worcestershire sauce: 1 tsp", "Bouillon cube: 1", "Ramen seasoning packet", "Soup base: 1 tbsp",
      "Brewer's yeast: 1 tbsp", "Licorice: 30g", "Surimi: 100g", "Soy glaze: 1 tbsp", "Rice with a splash of soy", "Chicken parmesan: 200g", "Parmesan chicken", "Chicken parmigiana",
      "Eggplant parmigiana", "Veal parm", "Eggplant parm", "Orange chicken: 150g", "Orange beef", "General Tso's chicken", "Sesame chicken", "Sweet and sour chicken",
      "Sweet & sour pork", "Chicken katsu", "Tonkatsu", "Chicken fried steak", "Country fried steak", "Beef and broccoli: 300g", "Beef & broccoli", "Broccoli beef",
      "Mongolian beef", "Chicken teriyaki", "Kung pao chicken", "Fried rice: 200g", "Egg rolls: 2", "Spring rolls: 2", "Potstickers: 6", "Pork dumplings: 6",
    ]);
    expectPass(["Beef: 150g", "Broccoli: 100g", "Chicken breast (grilled): 150g", "Pork tenderloin: 150g", "Rice (cooked): 150g"]);
  });
  it("'wheat free' is no safe phrase, and '&' never makes the safe phrase 'corn flour'", () => {
    expectBlocked(["Wheat-free bread: 2 slices", "Wheat-free tamari: 15g", "Corn & flour tortillas: 2", "Corn tortillas (white corn & flour): 2", "Corn+flour tortillas: 2"]);
  });
  it("the new hedge phrases void a label", () => {
    expectBlocked([
      "Gluten-free penne (when you can): 75g",
      "Gluten-free penne (what you have): 75g",
      "Gluten-free bread (on hand): 60g",
      "Gluten-free oats (if you can find them): 40g",
      "Gluten-free pasta of choice: 75g",
    ]);
    expectPass(["Gluten-free penne: 75g", "Gluten-free bread: 60g"]);
  });
});

describe("the new soy, fish and shellfish words", () => {
  it("shoyu, soysauce, gochujang, ponzu and doenjang are soy; light and dark soy are soy sauce", () => {
    expectBlocked(["Shoyu: 15g", "Soysauce: 15g", "Gochujang: 15g", "Ponzu: 15ml", "Doenjang: 15g", "Light soy: 1 tbsp", "Tamari: 15g"], { allergies: ["soy"] });
  });
  it("curry pastes, shrimp paste, belacan, terasi, sambal and nam pla are fish and shellfish; fish sauce is shellfish too", () => {
    const lines = ["Red curry paste: 15g", "Green curry paste: 15g", "Massaman paste: 20g", "Panang curry paste: 20g", "Shrimp paste: 5g", "Belacan: 5g", "Terasi: 5g", "Sambal oelek: 10g", "Nam pla: 10ml", "Fish sauce: 10ml"];
    expectBlocked(lines, { allergies: ["fish"] });
    expectBlocked(lines, { allergies: ["shellfish"] });
    expectPass(["Chili garlic sauce: 10g", "Curry powder: 1 tsp"], { allergies: ["fish"] });
  });
});
