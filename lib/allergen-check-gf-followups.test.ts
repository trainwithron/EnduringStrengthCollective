import { describe, expect, it } from "vitest";
import { checkLines } from "./allergen-check";
import R7 from "./fixtures/gluten-review-r7.json";
import R8 from "./fixtures/gluten-review-r8.json";
import R9 from "./fixtures/gluten-review-r9.json";

// Gluten-free follow-ups (Dec 1), from a probe of the gluten-free meal matcher. Each line is checked the way the meal pipeline checks it: "<line> (matched: <USDA food>)".
// 1. a corn tortilla is safe in either word order, labelled or not (USDA writes "Tortilla, corn"); flour, wheat and mixed tortillas stay blocked
// 2. tamari matched to USDA's wheat-free tamari is safe; soy sauce, and any soy sauce record made with wheat, stays blocked
// 3. a gluten-free pasta shape matched to a gluten-free pasta record is safe; a bare shape, or a labelled shape matched to a regular pasta record, stays blocked
// 4. couscous is wheat: a gluten-free label never covers it
const celiac = { allergies: ["wheat or gluten"] };
const blocked = (line: string) => checkLines([line], celiac).length > 0;
const expectPass = (lines: string[]) => {
  for (const l of lines) expect(blocked(l), `should pass: ${l} -> ${checkLines([l], celiac)[0]?.matched}`).toBe(false);
};
const expectBlocked = (lines: string[]) => {
  for (const l of lines) expect(blocked(l), `should be blocked: ${l}`).toBe(true);
};

describe("1. corn tortillas", () => {
  it("a corn tortilla matched to USDA's corn tortilla passes, in either word order, labelled or not", () => {
    expectPass([
      "Corn tortillas: 60g (matched: Tortilla, corn)",
      "Corn tortillas: 2 (matched: Tortillas, ready-to-bake or -fry, corn)",
      "Corn tortillas: 2 (matched: Tortillas, ready-to-bake or -fry, corn, without added salt)",
      "2 corn tortillas (matched: Tortilla, corn)",
      "Tortillas, corn: 2",
      "Tortillas, corn: 2 (matched: Tortilla, corn)",
      "Tortilla (corn): 1 (matched: Tortillas, ready-to-bake or -fry, corn)",
      "Gluten-free corn tortillas: 2 (matched: Tortilla, corn)",
      "Corn tortillas (gluten-free): 2 (matched: Tortillas, ready-to-bake or -fry, corn)",
      "2 corn tortillas",
    ]);
  });
  it("flour, wheat and mixed tortillas, a plain tortilla and any other tortilla record stay blocked", () => {
    expectBlocked([
      "Flour tortillas: 2 (matched: Tortillas, ready-to-bake or -fry, flour)",
      "Flour tortilla (8 inch)",
      "Tortillas, flour: 2",
      "Tortilla (flour): 1",
      "Whole wheat tortillas: 2",
      "Wheat tortilla (matched: Tortilla, corn)",
      "Tortillas: 2 (matched: Tortilla, corn)",
      "Taco: 2 (matched: Tortilla, corn)",
      "Tortilla: 1",
      "Corn tortillas: 2 (matched: Tortillas, ready-to-bake or -fry, flour)",
      "Corn tortillas: 2 (matched: Tortilla, NFS)",
      "Corn tortillas: 2 (matched: Tortillas, corn and flour)",
      "Corn tortillas: 2 (matched: Tortilla, corn and wheat)",
      "Corn and wheat tortillas: 2",
      "Tortillas (corn and wheat): 2",
      "Tortilla, corn and flour: 1",
      "Tortillas, corn/wheat: 2",
      "Tortilla, corn or flour: 1",
      "Tortilla (corn blend): 1 (matched: Tortilla, corn)",
      "Corn-wheat blend tortillas: 2",
      "Mixed corn and flour tortillas: 2",
      "Mixed corn tortillas: 2 (matched: Tortilla, corn)",
      "Corn tortilla blend: 2 (matched: Tortilla, corn)",
    ]);
  });
});

describe("2. tamari", () => {
  it("tamari matched to USDA's tamari passes", () => {
    expectPass([
      "Gluten-free tamari sauce (matched: Soy sauce made from soy (tamari))",
      "Gluten-free tamari: 1 tbsp (matched: Soy sauce made from soy (tamari))",
      "Tamari (gluten-free): 15g (matched: Soy sauce made from soy (tamari))",
      "Tamari (gluten-free soy sauce): 15g (matched: Soy sauce made from soy (tamari))",
    ]);
  });
  it("soy sauce, and tamari matched to a soy sauce made with wheat, stay blocked", () => {
    expectBlocked([
      "Soy sauce: 15g",
      "Soy sauce: 15g (matched: Soy sauce made from soy (tamari))",
      "Low sodium soy sauce (matched: Soy sauce made from soy (tamari))",
      "Gluten-free tamari sauce (matched: Soy sauce made from soy and wheat (shoyu))",
      "Tamari: 15g (matched: Soy sauce made from soy and wheat (shoyu))",
      "Tamari: 15g (matched: Soy sauce)",
      "Tamari: 15g (matched: Soy sauce made from hydrolyzed vegetable protein)",
      "Sauce: 15g (matched: Soy sauce made from soy (tamari))",
      "Gluten-free tamari (if available): 15g (matched: Soy sauce made from soy (tamari))",
      "Gluten-free soy sauce: 15g (matched: Soy sauce made from soy (tamari))",
      "Wheat-free tamari: 15g",
      "Tortillas, corn (gluten-free): 2 (matched: Tortilla, corn)",
    ]);
  });
});

describe("3. gluten-free pasta shapes", () => {
  it("a labelled shape matched to a gluten-free pasta record passes", () => {
    expectPass([
      "Gluten-free spaghetti (cooked) (matched: Pasta, gluten free)",
      "Gluten-free penne: 75g (matched: Pasta, gluten-free, corn, dry)",
      "GF fusilli (dry): 75g (matched: Pasta, gluten free)",
      "Gluten-free rotini (matched: Pasta, gluten free)",
      "Gluten-free rotini pasta (matched: Pasta, gluten free)",
      "Gluten-free macaroni (matched: Pasta, gluten-free, corn, dry)",
      "Gluten-free elbows (matched: Pasta, gluten free)",
      "Gluten-free elbow macaroni (cooked): 140g (matched: Pasta, gluten free)",
      "Gluten-free linguine (matched: Pasta, gluten free)",
      "Gluten-free fettuccine (matched: Pasta, gluten free)",
      "Gluten-free rigatoni (matched: Pasta, gluten free)",
      "Gluten-free farfalle (matched: Pasta, gluten free)",
      "Gluten-free ziti (matched: Pasta, gluten free)",
      "Gluten-free orzo (matched: Pasta, gluten free)",
      "Spaghetti (gluten-free): 75g (matched: Pasta, gluten free)",
      "Penne (certified gluten-free), cooked: 150g (matched: Pasta, gluten-free, corn, dry)",
    ]);
  });
  it("a bare shape, a shape with 'pasta', or a labelled shape matched to a regular or other record stays blocked", () => {
    expectBlocked([
      "Spaghetti: 75g",
      "Spaghetti (cooked): 150g (matched: Pasta, gluten free)",
      "Penne Pasta (dry): 75g",
      "Penne Pasta (dry): 75g (matched: Pasta, dry, enriched)",
      "Rotini: 75g",
      "Farfalle (cooked): 150g",
      "Ziti: 100g",
      "Elbow macaroni: 100g",
      "Orzo: 50g",
      "Gluten-free spaghetti (cooked) (matched: Pasta, cooked)",
      "Gluten-free penne: 75g (matched: Pasta, dry, enriched)",
      "Gluten-free rotini (matched: Pasta, whole grain, 51% whole wheat, cooked)",
      "Gluten-free spaghetti (matched: Pasta, gluten free, wheat starch)",
      "Gluten-free spaghetti (matched: Pasta, not gluten free)",
      "Gluten-free spaghetti (matched: Pasta, homemade, made with egg, cooked)",
      "Gluten-free spaghetti (if available) (matched: Pasta, gluten free)",
      "Spaghetti (gluten-free optional): 75g (matched: Pasta, gluten free)",
      "Gluten-free or regular spaghetti (matched: Pasta, gluten free)",
      "Gluten-free spaghetti, regular penne (matched: Pasta, gluten free)",
      "Gluten-free bread: 60g (matched: Pasta, gluten free)",
    ]);
  });
});

describe("4. couscous is wheat, whatever the label", () => {
  it("labelled couscous is blocked", () => {
    expectBlocked([
      "Gluten-free couscous",
      "Gluten-free couscous (cooked): 150g",
      "Couscous (gluten-free): 150g",
      "GF couscous: 150g",
      "Certified gluten-free couscous: 150g",
      "Gluten-free pearl couscous: 150g",
      "Gluten-free couscous (cooked): 150g (matched: Couscous, plain, cooked)",
      "Gluten-free couscous (matched: Rice, white, cooked, no added fat)",
    ]);
  });
});

describe("5. English muffin as USDA writes it", () => {
  it("a labelled English muffin matched to 'Muffin, English' passes", () => {
    expectPass([
      "Gluten-free English muffin (matched: Muffin, English)",
      "Gluten-free English muffin: 1 (matched: Muffin, English)",
      "English muffin (gluten-free): 1 (matched: Muffin, English)",
      "Gluten-free English muffins: 2 (matched: Muffins, English, toasted)",
    ]);
  });
  it("an unlabelled or hedged English muffin, or a labelled one matched to a wheat or other record, stays blocked", () => {
    expectBlocked([
      "English muffin: 1",
      "English muffin: 1 (matched: Muffin, English)",
      "Gluten-free English muffin (if available) (matched: Muffin, English)",
      "Gluten-free English muffin (matched: Muffin, English, whole wheat)",
      "Gluten-free English muffin (matched: Muffin, blueberry)",
      "Gluten-free bread (matched: Muffin, English)",
    ]);
  });
});

describe("6. wrap as USDA writes it", () => {
  it("a labelled wrap matched to 'Sandwich wrap' passes", () => {
    expectPass([
      "Gluten-free wrap (matched: Sandwich wrap, NFS)",
      "Gluten-free wrap: 1 (matched: Sandwich wrap, NFS)",
      "Wrap (gluten-free): 1 (matched: Sandwich wrap, NFS)",
    ]);
  });
  it("an unlabelled or hedged wrap, or a labelled wrap matched to a dish record, stays blocked", () => {
    expectBlocked([
      "Wrap: 1",
      "Wrap: 1 (matched: Sandwich wrap, NFS)",
      "Gluten-free wrap (optional GF) (matched: Sandwich wrap, NFS)",
      "Gluten-free wrap (matched: Pig in a blanket)",
      "Gluten-free wrap (matched: Pigs in a blanket, sausage in pastry)",
      "Pig in a blanket: 1",
      "Pigs in blankets: 3",
      "Gluten-free wrap (matched: Turkey sandwich, on white bread)",
      "Gluten-free wrap (matched: Sandwich, NFS)",
      "Gluten-free wrap (matched: Sandwich wrap, whole wheat)",
      "Gluten-free bread (matched: Sandwich wrap, NFS)",
    ]);
  });
});

describe("7. wheat and rye breads named in the matched record", () => {
  it("pumpernickel is rye: never covered, on the line or in the record", () => {
    expectBlocked([
      "Gluten-free bagel: 80g (matched: Bagel, pumpernickel)",
      "Gluten-free pumpernickel bread: 60g",
      "Pumpernickel (gluten-free): 60g",
      "Gluten-free pumpernickel (matched: Bread, pumpernickel, gluten free)",
      "Pumpernickel: 60g",
    ]);
  });
  it("a labelled line matched to a record naming a wheat bread is blocked unless the record reads gluten-free", () => {
    expectBlocked([
      "Gluten-free bread (matched: Bread, sourdough)",
      "Gluten-free sourdough (matched: Sourdough)",
      "Gluten-free sourdough (matched: Bread, sourdough)",
      "Gluten-free sourdough (matched: Sourdough, not gluten free)",
      "Gluten-free bread (matched: Challah)",
      "Gluten-free challah (matched: Challah)",
      "Gluten-free brioche (matched: Brioche)",
      "Gluten-free bread (matched: Brioche bun)",
      "Gluten-free matzo (matched: Matzo)",
      "Gluten-free bread (matched: Matzah, plain)",
      "Gluten-free crackers (matched: Matzoh, whole wheat)",
      "Gluten-free bread (matched: Panettone)",
      "Gluten-free panettone (matched: Panettone)",
      "Gluten-free focaccia (matched: Focaccia)",
      "Gluten-free ciabatta (matched: Ciabatta roll)",
      "Gluten-free naan (matched: Naan)",
      "Gluten-free bread (matched: Naan, plain)",
      "Gluten-free pita (matched: Pita)",
      "Gluten-free pita bread (matched: Pita bread)",
      "Gluten-free baguette (matched: Baguette)",
      "Gluten-free croissant (matched: Croissant, butter)",
      "Gluten-free roti (matched: Roti)",
      "Gluten-free wrap (matched: Lavash)",
      "Challah: 1 slice",
      "Matzo: 1 sheet",
      "Panettone: 1 slice",
      "Lavash: 1",
    ]);
  });
  it("the same bread matched to a record that reads gluten-free passes, and the gluten-free bread record still passes", () => {
    expectPass([
      "Gluten-free sourdough (matched: Sourdough, gluten free)",
      "Gluten-free naan: 1 (matched: Naan, gluten-free)",
      "Gluten-free bread: 60g (matched: Bread, gluten free)",
      "Gluten-free bagel: 70g (1 bagel) (matched: Bagel)",
    ]);
  });
});

describe("8. shoyu and meatballs are gluten", () => {
  it("shoyu is soy sauce brewed with wheat: never covered, and it is soy", () => {
    expectBlocked(["Shoyu: 15g", "Gluten-free shoyu: 15g", "Shoyu (gluten-free): 15g", "Gluten-free sauce (matched: Shoyu)", "Tamari or shoyu: 15g"]);
    expect(checkLines(["Shoyu: 15g"], { allergies: ["soy"] }).length).toBeGreaterThan(0);
  });
  it("meatballs are bound with breadcrumbs: blocked unless the label is on the meatballs", () => {
    expectBlocked([
      "Meatballs: 150g",
      "Turkey meatballs: 150g",
      "Gluten-free spaghetti and meatballs (matched: Pasta, gluten free)",
      "Gluten-free spaghetti with meatballs",
      "Gluten-free pasta and meatballs (matched: Pasta, gluten free)",
      "Gluten-free meatballs (if available): 150g",
      "Gluten-free meatballs: 150g (matched: Meatballs, with breadcrumbs)",
    ]);
    expectPass(["Gluten-free meatballs: 150g", "Meatballs (gluten-free): 150g", "Gluten-free spaghetti and gluten-free meatballs"]);
    // (round 7 allowlist: "and" another food is no "with X" part, so the pasta record is not relaxed)
    expectBlocked(["Gluten-free spaghetti and gluten-free meatballs (matched: Pasta, gluten free)"]);
  });
});

describe("9. corn tortillas beside other mixed foods, and gluten-free sourdough bread", () => {
  it("a mix word on another food does not void the corn tortilla", () => {
    expectPass([
      "Corn tortillas with mixed greens (matched: Tortilla, corn)",
    ]);
    // (round 7 allowlist: only a "with X" part is another food beside a relaxed food; any other word in the line means no relaxation)
    expectBlocked([
      "Corn tortillas: 2. Mixed berries on the side (matched: Tortilla, corn)",
      "Corn tortillas and a mixed salad (matched: Tortillas, ready-to-bake or -fry, corn)",
      "Mixed corn tortillas: 2 (matched: Tortilla, corn)",
      "Corn tortilla blend: 2 (matched: Tortilla, corn)",
      "Corn tortillas (blend): 2 (matched: Tortilla, corn)",
      "Corn tortillas (mixed): 2 (matched: Tortilla, corn)",
      "Corn tortillas, corn/wheat blend (matched: Tortilla, corn)",
      "Mixed tortillas: 2 (matched: Tortilla, corn)",
      "Corn and flour tortillas: 2 (matched: Tortilla, corn)",
    ]);
  });
  it("a labelled sourdough bread matched to a gluten-free bread record passes; unlabelled, hedged or a plain sourdough record blocks", () => {
    expectPass([
      "Gluten-free sourdough bread (matched: Bread, gluten free)",
      "Gluten-free sourdough bread: 60g (2 slices) (matched: Bread, gluten free)",
      "Sourdough bread (gluten-free): 60g (matched: Bread, gluten free)",
      "Gluten-free sourdough bread: 60g",
    ]);
    expectBlocked([
      "Sourdough bread: 60g",
      "Sourdough bread: 60g (matched: Bread, gluten free)",
      "Gluten-free sourdough bread (matched: Bread, sourdough)",
      "Gluten-free sourdough bread (matched: Sourdough bread)",
      "Gluten-free sourdough bread (matched: Bread, wheat)",
      "Gluten-free sourdough bread (matched: Bread, not gluten free)",
      "Gluten-free sourdough bread (if available) (matched: Bread, gluten free)",
      "Gluten-free or regular sourdough bread (matched: Bread, gluten free)",
      "Gluten-free sourdough rye bread (matched: Bread, gluten free)",
    ]);
  });
});

describe("10. gluten-free buns and rolls matched to a gluten-free roll record", () => {
  it("a labelled bun, burger bun, hamburger bun, hot dog bun or roll covers the record's 'roll' when the record reads gluten-free", () => {
    expectPass([
      "Gluten-free burger bun (matched: Roll, gluten free)",
      "Gluten-free burger bun: 1 (75g) (matched: Roll, gluten free)",
      "Gluten-free bun (matched: Roll, gluten free)",
      "Gluten-free hamburger bun (matched: Rolls, gluten-free)",
      "Gluten-free hot dog bun (matched: Roll, gluten free)",
      "Hamburger bun (gluten-free): 1 (matched: Roll, gluten free)",
      "Gluten-free roll (matched: Roll, gluten free)",
      "Gluten-free dinner roll (matched: Roll, gluten free)",
    ]);
  });
  it("an unlabelled bun, a bao bun, and a labelled bun matched to a wheat roll record stay blocked", () => {
    expectBlocked([
      "Bun: 1",
      "Burger bun: 1 (matched: Roll, gluten free)",
      "Hamburger bun: 1",
      "Bao bun: 1",
      "Bao buns: 2 (matched: Roll, gluten free)",
      "Gluten-free burger bun (matched: Roll, white, hamburger bun)",
      "Gluten-free bun (matched: Roll, white, hamburger bun)",
      "Gluten-free hamburger bun (matched: Rolls, hamburger or hotdog, plain)",
      "Gluten-free burger bun (matched: Roll, whole wheat)",
      "Gluten-free bun (matched: Rolls, dinner, wheat)",
      "Gluten-free bun (matched: Roll, white, soft)",
      "Gluten-free roll (matched: Roll, rye)",
      "Gluten-free burger bun (matched: Roll, not gluten free)",
      "Gluten-free burger bun (matched: Roll, gluten free, wheat starch)",
      "Gluten-free burger bun (if available) (matched: Roll, gluten free)",
      "Gluten-free or regular burger bun (matched: Roll, gluten free)",
      "Gluten-free bread (matched: Roll, gluten free)",
    ]);
  });
});

describe("11. verifier review (Dec 1): gochujang, Thai pastes, bao, wheat noodles", () => {
  const hitsFor = (line: string, allergy: string) => checkLines([line], { allergies: [allergy] }).filter((h) => h.kind === "allergy").length > 0;
  it("gochujang is gluten unless labelled right in front, and is always soy", () => {
    expectBlocked([
      "Gochujang: 15g",
      "Gochujang (gluten-free): 15g",
      "Gochujang, gluten-free: 15g",
      "Gluten-free Korean gochujang: 15g",
      "Gluten-free sauce: 15g (matched: Gochujang)",
      "Gluten-free gochujang (if available): 15g",
      "Gluten-free gochujang: 15g (matched: Gochujang, wheat)",
    ]);
    expectPass(["Gluten-free gochujang: 15g", "Certified gluten-free gochujang: 1 tbsp"]);
    for (const l of ["Gochujang: 15g", "Gluten-free gochujang: 15g"]) expect(hitsFor(l, "soy"), l).toBe(true);
  });
  it("Thai curry pastes, shrimp paste, belacan, terasi, sambal and fish sauce are fish and shellfish", () => {
    const lines = [
      "Red curry paste: 15g",
      "Green curry paste: 1 tbsp",
      "Yellow curry paste: 15g",
      "Thai curry paste: 15g",
      "Massaman curry paste: 20g",
      "Panang curry paste: 20g",
      "Massaman paste: 20g",
      "Shrimp paste: 5g",
      "Belacan: 5g",
      "Terasi: 5g",
      "Sambal oelek: 10g",
      "Sambal terasi: 10g",
      "Fish sauce: 10ml",
    ];
    for (const l of lines) {
      expect(hitsFor(l, "fish"), `fish: ${l}`).toBe(true);
      expect(hitsFor(l, "shellfish"), `shellfish: ${l}`).toBe(true);
    }
    for (const l of ["Chili garlic sauce: 10g", "Harissa: 10g", "Vegan red curry paste: 15g", "Curry powder: 1 tsp"]) {
      expect(hitsFor(l, "fish"), `fish: ${l}`).toBe(false);
      expect(hitsFor(l, "shellfish"), `shellfish: ${l}`).toBe(false);
    }
  });
  it("bao is gluten and never covered", () => {
    expectBlocked([
      "Bao bun: 1",
      "Gluten-free bao bun: 1",
      "Gluten-free bao: 2",
      "Gluten-free bun (matched: Bao bun)",
      "Gluten-free bun: 1 (matched: Bao, steamed bun)",
      "Steamed baozi: 2",
    ]);
  });
  it("a wheat noodle named in the record blocks a labelled line unless the record reads gluten-free; bare udon, ramen and soba are blocked", () => {
    expectBlocked([
      "Gluten-free noodles (matched: Noodles, japanese, soba, cooked)",
      "Gluten-free noodles: 150g (matched: Noodles, japanese, udon, cooked)",
      "Gluten-free noodles (matched: Ramen noodles, cooked)",
      "Gluten-free noodles (matched: Noodles, japanese, somen, cooked)",
      "Gluten-free noodles (matched: Lo mein noodles)",
      "Gluten-free noodles (matched: Noodles, chinese, chow mein)",
      "Gluten-free noodles (matched: Noodles, egg, cooked, enriched)",
      "Gluten-free noodles (matched: Egg noodles, cooked)",
      "Gluten-free soba noodles (matched: Noodles, japanese, soba, cooked)",
      "Gluten-free udon (matched: Udon noodles)",
      "Gluten-free ramen (matched: Ramen, instant)",
      "Udon: 200g",
      "Ramen: 1 pack",
      "Soba: 150g",
      "Soba noodles (cooked): 150g",
      "Somen: 100g",
      "Lo mein: 1 cup",
      "Chicken chow mein: 1 cup",
      "Egg noodles: 150g",
    ]);
    expectPass([
      "Gluten-free noodles (matched: Rice noodles, cooked)",
      "Gluten-free noodles: 150g (matched: Rice noodles, cooked)",
      "Rice noodles (cooked): 180g (matched: Rice noodles, cooked)",
      "Gluten-free soba noodles: 150g",
      "Gluten-free soba (matched: Soba noodles, gluten free)",
      "100% buckwheat soba (gluten-free): 150g",
    ]);
  });
  it("gluten-free tamari matched to USDA tamari passes gluten end to end, and still flags soy", () => {
    const line = "GF tamari: 15g (matched: Soy sauce made from soy (tamari))";
    expectPass([line]);
    expect(hitsFor(line, "soy")).toBe(true);
  });
});

describe("the must-still-block twins of every relaxation", () => {
  it("tortillas", () => {
    expectBlocked([
      "Corn tortillas: 2 (matched: Tortillas, ready-to-bake or -fry, flour)",
      "Corn tortillas: 2 (matched: Tortillas, corn and flour)",
      "Corn tortillas: 2 (matched: Tortillas, corn or flour)",
      "Corn tortillas: 2 (matched: Tortillas, corn and/or flour)",
      "Gluten-free corn tortillas: 2 (matched: Tortillas, corn and/or flour)",
      "Tortillas, corn: 2 (matched: Tortilla, flour)",
      "GF wrap with a flour tortilla",
      "Gluten-free wrap with a flour tortilla (matched: Sandwich wrap, NFS)",
    ]);
  });
  it("soy sauce and tamari", () => {
    expectBlocked([
      "Soy sauce (matched: Soy sauce made from soy (tamari))",
      "Tamari (matched: Soy sauce made from soy and wheat (shoyu))",
      "Gluten-free tamari (matched: Soy sauce made from soy and wheat (shoyu))",
      "Tamari or soy sauce: 15g",
      "Tamari or soy sauce: 15g (matched: Soy sauce made from soy (tamari))",
      "Gluten-free tamari or soy sauce (matched: Soy sauce made from soy (tamari))",
    ]);
  });
  it("pasta", () => {
    expectBlocked([
      "Spaghetti (matched: Pasta, gluten free)",
      "Spaghetti: 75g (matched: Pasta, gluten-free, corn, dry)",
      "Gluten-free spaghetti (matched: Spaghetti, whole-wheat, cooked)",
      "Gluten-free spaghetti (matched: Pasta, whole-wheat, cooked)",
      "GF penne or regular penne (matched: Pasta, gluten free)",
      "GF penne or regular penne",
      "Gluten-free spaghetti and garlic bread (matched: Pasta, gluten free)",
      "Gluten-free penne with garlic bread",
    ]);
  });
  it("English muffins", () => {
    expectBlocked([
      "Gluten-free English muffin (matched: Muffins, English, wheat)",
      "Gluten-free English muffin (matched: Muffins, English, whole-wheat)",
      "Gluten-free English muffin (matched: Muffin, English, rye)",
      "Gluten-free English muffin (matched: Muffins, English, mixed-grain (includes granola))",
    ]);
  });
  it("couscous, however it is spelled or matched", () => {
    expectBlocked([
      "Gluten-free cous cous: 150g",
      "Gluten-free cous-cous: 150g",
      "Gluten-free Couscous: 150g",
      "GF couscous (cooked) (matched: Couscous, cooked)",
      "Gluten-free rice (matched: Couscous, cooked)",
      "Quinoa (matched: Couscous, cooked)",
      "Gluten-free Israeli couscous: 150g",
      "Gluten-free ptitim: 100g",
      "Gluten-free fregola: 100g",
    ]);
  });
});

describe("the neighbours that must not change", () => {
  it("labelled barley, wheat bread, rye crackers, malt vinegar and seitan stay blocked", () => {
    expectBlocked([
      "Gluten-free barley (cooked): 100g",
      "Gluten-free wheat bread: 60g",
      "Gluten free wheat bread: 60g (matched: Schar, Gluten-Free, Wheat-Free, Classic White Bread)",
      "Gluten free rye crackers: 30g",
      "Gluten-free malt vinegar: 10g",
      "Gluten-free seitan: 100g",
    ]);
  });
  it("hedged, optional and either-or labels stay blocked", () => {
    expectBlocked([
      "Gluten-free bread (if available): 60g",
      "Gluten-free bread (if available): 60g (matched: Bread, gluten free)",
      "Pasta (gluten-free optional): 150g",
      "Pasta (gluten-free optional): 150g (matched: Pasta, gluten free)",
      "Gluten-free or regular pasta (cooked): 150g",
      "Gluten-free pasta or regular: 150g (matched: Pasta, gluten free)",
    ]);
  });
  it("unlabelled gluten foods stay blocked", () => {
    expectBlocked([
      "Bagel: 80g",
      "Bagel: 80g (matched: Bagel)",
      "Bread: 60g (2 slices)",
      "Pasta (cooked): 150g",
      "Pasta (cooked): 150g (matched: Pasta, cooked)",
      "Rolled oats: 40g",
      "Granola: 30g",
      "Crackers: 30g",
      "Flour tortilla: 1",
      "Soy sauce: 1 tbsp",
      "Breadcrumbs: 20g",
      "English muffin: 1",
      "Couscous (cooked): 150g",
      "Couscous (cooked): 150g (matched: Couscous, plain, cooked)",
    ]);
  });
  it("the gluten-free bread, pasta and crackers that passed still pass", () => {
    expectPass([
      "Gluten-free bread: 60g (2 slices) (matched: Bread, gluten free)",
      "Gluten-free bread: 60g",
      "Gluten-free pasta (cooked): 160g (matched: Pasta, gluten free)",
      "GF pasta (dry): 75g (matched: Pasta, gluten free)",
      "Gluten-free pasta (cooked): 160g",
      "Gluten-free crackers: 30g",
      "Gluten-free crackers: 10 crackers",
      "Gluten-free bagel: 70g (1 bagel) (matched: Bagel)",
      "Gluten-free tortilla: 30g (matched: Tortilla, NFS)",
      "Tamari (gluten-free soy sauce): 15g",
    ]);
  });
});

// The reviewer's inputs for 145011ee (in1-in4), every one a fixture. "[allergy] line" checks that allergy; any other line is checked for gluten.
const REVIEW_PASS: string[] = [
  "Tortillas, corn",
  "TORTILLAS, CORN: 2",
  "Tortillas,corn:2",
  "Tortilla(corn):1",
  "Corn tortillas: 2 (matched: Tortillas, corn, soft, enriched)",
  "[soy] Corn tortillas (matched: Tortilla, corn)",
  "[soy] Gluten-free penne (matched: Pasta, gluten free)",
  "[wheat] Gluten-free penne (matched: Pasta, gluten free)",
  "[wheat] Gluten-free English muffin (matched: Muffin, English)",
  "G.F. penne (matched: Pasta, gluten free)",
  "GLUTEN FREE PENNE (matched: PASTA, GLUTEN FREE)",
  "Gluten‐free penne (matched: Pasta, gluten free)",
  "Penne: gluten free (matched: Pasta, gluten free)",
  "[GF] penne (matched: Pasta, gluten free)",
  "Penne - gluten free (matched: Pasta, gluten free)",
  "Gluten-free elbow (matched: Pasta, gluten free)",
  "Gluten-free elbows (matched: Pasta, gluten free)",
  "Gluten-free orzo (matched: Pasta, gluten free)",
  "Gluten-free spaghetti (matched: Spaghetti, gluten free)",
  "English muffin, gluten-free (matched: Muffin, English)",
  "Gluten-free blueberry muffin (matched: Muffin, English)",
  "Gluten-free muffin (matched: Muffin, English)",
  "Gluten-free English muffin with jam (matched: Muffin, English)",
  "Gluten-free wraps: 2 (matched: Sandwich wrap, NFS)",
  "Gluten-free wrap with turkey (matched: Sandwich wrap, NFS)",
  "Gluten-free sourdough breads (matched: Breads, gluten free)",
  "Sourdough bread, gluten-free (matched: Bread, gluten free)",
  "GF sourdough bread: 2 slices (matched: Bread, gluten-free)",
  "Gluten-free burger buns: 2 (matched: Roll, gluten free)",
  "Gluten-free sushi roll (matched: Roll, gluten free)",
  "Gluten-free kaiser roll (matched: Roll, gluten free)",
  "Gluten-free bread roll (matched: Roll, gluten free)",
  "Gluten-free hot dog buns (matched: Rolls, gluten free)",
  "Gluten-free oats: 40g",
  "[soy] Corn tortillas: 2 (matched: Tortilla, corn)",
  "[egg] Gluten-free English muffin (matched: Muffin, English)",
  "Tortillas, corn: 2 (matched: Tortilla, corn)",
  "Tortilla (corn): 1",
  "Corn tortillas (matched: Tortillas, ready-to-bake or -fry, corn)",
  "Corn tortillas (matched: Tortillas, ready-to-bake or -fry, corn, without added salt)",
  "Corn tortillas: 2 (matched: Taco shells, baked)",
  "Corn tortillas with a side of mixed nuts (matched: Tortilla, corn)",
  "Fish tacos on corn tortillas (matched: Fish, tilapia)",
];
const REVIEW_BLOCK: string[] = [
  "Corn tortillas and flour tortillas (matched: Tortilla, corn)",
  "Tortillas (corn) with wheat wrap (matched: Tortilla, corn)",
  "Tortillas (corn) with wrap (matched: Tortilla, corn)",
  "Corn tortillas or regular (matched: Tortilla, corn)",
  "Corn tortillas or regular",
  "Corn tortillas (or regular): 2 (matched: Tortilla, corn)",
  "Corn tortillas (if available): 2 (matched: Tortilla, corn)",
  "Gluten-free corn tortillas (if available): 2 (matched: Tortilla, corn)",
  "Corn tortillas (gluten-free optional): 2 (matched: Tortilla, corn)",
  "Corn tortillas (if available): 2",
  "Corn tortillas or mixed (matched: Tortilla, corn)",
  "Corn tortillas (or blend): 2 (matched: Tortilla, corn)",
  "Corn tortillas or a blend (matched: Tortilla, corn)",
  "Corn tortillas (50/50): 2 (matched: Tortilla, corn)",
  "Corn tortillas (half and half): 2 (matched: Tortilla, corn)",
  "Corn tortillas: 2. Blended is fine. (matched: Tortilla, corn)",
  "Corn tortillas, any kind (matched: Tortilla, corn)",
  "Corn tortillas or whatever you have (matched: Tortilla, corn)",
  "Corn tortillas or store-bought (matched: Tortilla, corn)",
  "Corn tortillas (mixtas) (matched: Tortilla, corn)",
  "Tortillas mixtas (matched: Tortilla, corn)",
  "Corn tortillas or Mission (matched: Tortilla, corn)",
  "Tortillas (corn, or regular): 2",
  "Tortillas (corn, or regular): 2 (matched: Tortilla, corn)",
  "Tortillas (corn, mixed): 2",
  "Tortillas (corn, blend): 2",
  "Tortillas (corn, blended): 2",
  "Tortillas (corn, any): 2",
  "Tortillas (corn, if available): 2",
  "Tortillas (corn) or regular: 2",
  "Tortillas (corn; else regular): 2",
  "Tortillas, corn (half & half): 2",
  "Tortillas, corn (50% corn): 2",
  "Tortillas, corn, beans, salsa",
  "Burrito bowl: rice, beans, tortillas, corn, salsa",
  "Burrito bowl: rice, beans, tortillas, corn, salsa (matched: Rice, white, cooked)",
  "Tacos: chicken, tortillas, corn: 2",
  "Chicken, tortillas, corn. ",
  "Tortillas, corn, whole grain: 2",
  "Tortillas [corn]: 2",
  "Tortillas - corn: 2",
  "Tortillas: corn: 2",
  "Tortilla (corn) (matched: Tortilla, flour)",
  "Tortillas, corn: 2 (matched: Tortillas, ready-to-bake or -fry, flour)",
  "Corn tortillas: 2 (matched: Tortilla, with corn)",
  "Corn tortilla chips (matched: Tortilla, corn)",
  "Corn tortillas (matched: Tortilla chips, corn)",
  "Corn tortilla wrap (matched: Tortilla, corn)",
  "Corn tortillas with wheat-free mix (matched: Tortilla, corn)",
  "Corn tortillas and a flour-free mix (matched: Tortilla, corn)",
  "Corn tortillas (Mission soft): 2 (matched: Tortilla, corn)",
  "Tamari or regular (matched: Soy sauce made from soy (tamari))",
  "Tamari (or regular soy): 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari or light soy: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari or soya sauce: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari or soysauce: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari or soy-sauce: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari or SOY SAUCE: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari / soy sauce: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari or Kikkoman: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari or Maggi: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari or oyster sauce: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari or ponzu: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari or Worcestershire: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari (if available): 15g (matched: Soy sauce made from soy (tamari))",
  "Gluten-free tamari (if available): 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari (gluten-free optional): 15g (matched: Soy sauce made from soy (tamari))",
  "Gluten-free tamari or regular: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari, any kind (matched: Soy sauce made from soy (tamari))",
  "Tamari-style sauce (matched: Soy sauce made from soy (tamari))",
  "Tamari (soy sauce): 15g (matched: Soy sauce made from soy (tamari))",
  "Ponzu, not tamari (matched: Soy sauce made from soy (tamari))",
  "Sauce: 1 tbsp, tamari-free (matched: Soy sauce made from soy (tamari))",
  "Low-sodium soy, tamari: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari: 15g (matched: Soy sauce made from soy (tamari), soy sauce)",
  "Tamari: 15g (matched: Soy sauce made from soy (tamari) and wheat)",
  "Tamari: 15g (matched: Soy sauce made from soy (tamari) blend with soy sauce made from soy and wheat)",
  "TAMARI: 15g (matched: SOY SAUCE MADE FROM SOY (TAMARI))",
  "Gluten-free soy sauce: 15g (matched: Soy sauce made from soy (tamari))",
  "Gluten-free soy sauce or regular: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari and shoyu (matched: Soy sauce made from soy (tamari))",
  "Tamari, nama shoyu (matched: Soy sauce made from soy (tamari))",
  "[soy] Tamari: 15g (matched: Soy sauce made from soy (tamari))",
  "[wheat] Tamari: 15g (matched: Soy sauce made from soy (tamari))",
  "[wheat] Corn tortillas or regular (matched: Tortilla, corn)",
  "Gluten-free spaghetti (matched: Not gluten free pasta)",
  "Gluten-free spaghetti (matched: Non-gluten-free pasta)",
  "Gluten-free spaghetti (matched: Pasta, gluten free style)",
  "Gluten-free spaghetti (matched: Pasta, gluten-free type, enriched)",
  "Gluten-free spaghetti (matched: Pasta, gluten free (not certified))",
  "Gluten-free spaghetti (matched: Pasta, gluten free, and pasta, enriched)",
  "Gluten-free spaghetti (matched: Pasta, gluten free, wheat starch)",
  "Gluten-free spaghetti (matched: Pasta, gluten free, made with semolina)",
  "Gluten-free spaghetti (matched: Pasta, gluten free, may contain traces)",
  "Gluten-free spaghetti (matched: Pasta, gluten free, wheat-free)",
  "Gluten-free spaghetti (matched: Pasta, gluten free, low gluten)",
  "Gluten-free spaghetti (matched: Pasta, gluten free, egg noodles)",
  "Gluten-free spaghetti (matched: Pasta, fresh-refrigerated, gluten free pasta and regular)",
  "GF penne or regular penne (matched: Pasta, gluten free)",
  "GF penne or regular penne",
  "Gluten-free spaghetti and garlic bread (matched: Pasta, gluten free)",
  "GF penne, rigatoni (matched: Pasta, gluten free)",
  "GF penne and rigatoni (matched: Pasta, gluten free)",
  "Penne and GF rigatoni (matched: Pasta, gluten free)",
  "GF penne with regular (matched: Pasta, gluten free)",
  "GF penne (or any shape) (matched: Pasta, gluten free)",
  "GF penne (any brand) (matched: Pasta, gluten free)",
  "GF penne (Barilla) (matched: Pasta, gluten free)",
  "G-F penne (matched: Pasta, gluten free)",
  "Glutenfree penne (matched: Pasta, gluten free)",
  "Gluten free: penne (matched: Pasta, gluten free)",
  "Penne [gluten-free] (matched: Pasta, gluten free)",
  "Gluten-free penne pasta (matched: Pasta, gluten free)",
  "Gluten-free whole wheat penne (matched: Pasta, gluten free)",
  "Gluten-free spelt penne (matched: Pasta, gluten free)",
  "Gluten-free durum penne (matched: Pasta, gluten free)",
  "Gluten-free semolina penne (matched: Pasta, gluten free)",
  "Gluten-free egg noodles (matched: Pasta, gluten free)",
  "Gluten-free lasagna (matched: Pasta, gluten free)",
  "Gluten-free gnocchi (matched: Pasta, gluten free)",
  "Gluten-free spaghetti with meatballs (matched: Pasta, gluten free)",
  "Gluten-free spaghetti with GF meatballs (matched: Pasta, gluten free)",
  "Gluten-free penne with turkey meatballs (matched: Pasta, gluten free)",
  "Gluten-free penne, spaghetti (matched: Pasta, gluten free)",
  "Gluten-free spaghetti (matched: Spaghetti, with meatballs, gluten free)",
  "Gluten-free macaroni and cheese (matched: Pasta, gluten free)",
  "Gluten-free mac and cheese (matched: Pasta, gluten free)",
  "Gluten-free spaghetti (matched: Pasta with sauce, gluten free pasta, with breadcrumbs)",
  "Gluten-free English muffin (matched: Muffin, English, raisin-cinnamon)",
  "Gluten-free English muffin (matched: Muffins, English, plain, enriched, with ca prop (includes sourdough))",
  "Gluten-free English muffin or regular (matched: Muffin, English)",
  "Gluten-free English muffin (any) (matched: Muffin, English)",
  "Gluten-free English muffin with toast (matched: Muffin, English)",
  "Gluten-free English muffin with a regular English muffin (matched: Muffin, English)",
  "Gluten-free English muffin sandwich (matched: Muffin, English)",
  "Gluten-free English muffin (matched: Muffin, English, and bagel)",
  "Gluten-free English muffin (matched: Muffin, English, whole grain)",
  "GF English muffin (matched: Muffin, English, multigrain)",
  "Gluten-free English muffin (matched: Muffins, English, mixed-grain)",
  "Gluten-free wrap (matched: Sandwich wrap, flour)",
  "Gluten-free wrap (matched: Sandwich wrap, spinach)",
  "Gluten-free wrap (matched: Sandwich wrap, sandwich)",
  "Gluten-free wrap (matched: Sandwich wraps, with turkey and cheese)",
  "Gluten-free wrap or regular (matched: Sandwich wrap, NFS)",
  "Gluten-free wrap (any) (matched: Sandwich wrap, NFS)",
  "Gluten-free chicken wrap (matched: Sandwich wrap, NFS)",
  "Gluten-free spinach wrap (matched: Sandwich wrap, NFS)",
  "Gluten-free veggie wrap (matched: Sandwich wrap, NFS)",
  "Gluten-free wrap and sandwich (matched: Sandwich wrap, NFS)",
  "Gluten-free wrap with hummus and pita (matched: Sandwich wrap, NFS)",
  "Gluten-free wrap (matched: Sandwich wrap, sub roll)",
  "Gluten-free wrap (matched: Wrap sandwich, filled with meat)",
  "Gluten-free tortilla (matched: Sandwich wrap, NFS)",
  "Gluten-free lavash wrap (matched: Sandwich wrap, NFS)",
  "Gluten-free wrap (matched: Sandwich wrap, gluten-free style)",
  "Gluten-free sourdough bread (matched: Bread, gluten free, style)",
  "Gluten-free sourdough bread (matched: Bread, gluten free type)",
  "Gluten-free sourdough bread (matched: Bread, not certified gluten free)",
  "Gluten-free sourdough bread (matched: Gluten free bread, not)",
  "Gluten-free sourdough bread (matched: Bread, gluten free (not))",
  "Gluten-free sourdough bread (matched: Bread, gluten free, wheat-free)",
  "Gluten-free sourdough bread (matched: Bread, gluten free, made with sourdough starter)",
  "Gluten-free sourdough bread or regular (matched: Bread, gluten free)",
  "Gluten-free sourdough bread (any) (matched: Bread, gluten free)",
  "Gluten-free sourdough bread and a bagel (matched: Bread, gluten free)",
  "Gluten-free sourdough bread (matched: Bread, gluten free and bread, white)",
  "Gluten-free sourdough bread (matched: Bread, gluten-free, white, and bread, sourdough)",
  "Gluten-free sourdough bread (matched: Bread, gluten-free, multigrain)",
  "Gluten-free rye sourdough bread (matched: Bread, gluten free)",
  "Gluten-free spelt sourdough bread (matched: Bread, gluten free)",
  "Gluten-free sourdough bread with garlic bread (matched: Bread, gluten free)",
  "Gluten-free sourdough (matched: Bread, gluten free)",
  "Gluten-free sourdough toast (matched: Bread, gluten free)",
  "Gluten-free bread (matched: Bread, sourdough, gluten free)",
  "Gluten-free naan (matched: Naan, gluten-free style)",
  "Gluten-free naan (matched: Naan, not certified gluten-free)",
  "Gluten-free burger bun (matched: Roll, gluten free style)",
  "Gluten-free burger bun (matched: Not gluten free roll)",
  "Gluten-free burger bun (matched: Roll, gluten free, (not certified))",
  "Gluten-free burger bun (matched: Roll, gluten free, wheat-free)",
  "Gluten-free burger bun (matched: Roll, gluten free, and roll, white)",
  "Gluten-free burger bun (matched: Roll, gluten free, sweet)",
  "Gluten-free burger bun (matched: Roll, gluten free, cinnamon)",
  "Gluten-free burger bun (matched: Rolls, gluten-free, hamburger)",
  "Gluten-free burger bun or regular (matched: Roll, gluten free)",
  "Gluten-free burger bun (any) (matched: Roll, gluten free)",
  "Gluten-free burger bun and a dinner roll (matched: Roll, gluten free)",
  "Gluten-free brioche bun (matched: Roll, gluten free)",
  "Gluten-free pretzel bun (matched: Roll, gluten free)",
  "Gluten-free bao bun (matched: Roll, gluten free)",
  "Gluten-free sub roll (matched: Roll, gluten free)",
  "Gluten-free cinnamon roll (matched: Roll, gluten free)",
  "Gluten-free spring roll (matched: Roll, gluten free)",
  "Gluten-free egg roll (matched: Roll, gluten free)",
  "Gluten-free hoagie roll (matched: Roll, gluten free)",
  "Gluten-free bun (matched: Roll, gluten free, wheat starch)",
  "Gluten-free bun with turkey burger (matched: Roll, gluten free)",
  "Turkey burger on a gluten-free bun (matched: Roll, gluten free)",
  "Turkey burger on a bun (matched: Roll, gluten free)",
  "Bagel: 80g",
  "Bread: 60g",
  "Whole wheat bread: 60g",
  "Pasta (cooked): 150g",
  "Oats: 40g",
  "Rolled oats: 40g",
  "Granola: 30g",
  "Crackers: 30g",
  "Flour tortilla: 1",
  "Soy sauce: 1 tbsp",
  "Breadcrumbs: 20g",
  "English muffin: 1",
  "Couscous: 150g",
  "Spaghetti: 75g",
  "Penne: 75g",
  "Bun: 1",
  "Roll: 1",
  "Wrap: 1",
  "Gluten-free barley: 100g",
  "Gluten-free wheat bread: 60g",
  "Gluten-free rye crackers: 30g",
  "Gluten-free malt vinegar: 10g",
  "Gluten-free seitan: 100g",
  "Gluten-free couscous: 150g",
  "Gluten-free bread (if available): 60g (matched: Bread, gluten free)",
  "Gluten-free penne (gluten-free optional) (matched: Pasta, gluten free)",
  "Penne (gluten-free optional) (matched: Pasta, gluten free)",
  "Gluten-free penne or regular (matched: Pasta, gluten free)",
  "Gluten-free English muffin (if available) (matched: Muffin, English)",
  "Gluten-free wrap or regular (matched: Sandwich wrap, NFS)",
  "Gluten-free burger bun (if available) (matched: Roll, gluten free)",
  "Gluten-free sourdough bread (if available) (matched: Bread, gluten free)",
  "Gluten-free corn tortillas or regular (matched: Tortilla, corn)",
  "Soy sauce (matched: Soy sauce made from soy (tamari))",
  "Tamari (matched: Soy sauce made from soy and wheat (shoyu))",
  "Tamari or soy sauce",
  "Gluten-free spaghetti (matched: Spaghetti, whole-wheat, cooked)",
  "GF penne or regular penne",
  "Gluten-free spaghetti and garlic bread (matched: Pasta, gluten free)",
  "GF wrap with a flour tortilla",
  "Gluten-free bagel (matched: Bagel, pumpernickel)",
  "Gluten-free oats (if available): 40g",
  "[soy] Shoyu: 15g",
  "[soy] Tamari: 15g",
  "[soy] Edamame",
  "[soy] Gluten-free tamari: 15g (matched: Soy sauce made from soy (tamari))",
  "[wheat] Tortillas, corn, beans, salsa",
  "[wheat] Tamari or regular (matched: Soy sauce made from soy (tamari))",
  "[wheat] Gluten-free couscous",
  "[peanut] Peanut butter on corn tortillas (matched: Tortilla, corn)",
  "[dairy] Gluten-free macaroni and cheese (matched: Pasta, gluten free)",
  "[sesame] Gluten-free wrap with hummus (matched: Sandwich wrap, NFS)",
  "Tortillas, corn, or regular: 2",
  "Tortillas, corn, or flour: 2",
  "Tortillas, corn, if available: 2",
  "Tortillas, corn; regular: 2",
  "Tortillas, corn, mixed: 2",
  "Tortillas, corn, blend: 2",
  "Tortillas, corn (gluten-free): 2 (matched: Tortilla, corn)",
  "Tortilla (corn): 1 (matched: Tortilla, NFS)",
  "Tortilla (corn): 1 (matched: Tortillas, ready-to-bake or -fry, flour)",
  "Corn tortillas (matched: Tortilla, NFS)",
  "Corn tortillas: 2 (matched: Tortilla, corn, with wheat)",
  "Corn tortilla quesadilla (matched: Tortilla, corn)",
  "Corn tortillas, no flour (matched: Tortilla, corn)",
  "Corn tortillas, not flour (matched: Tortilla, corn)",
  "Fish tacos (2 corn tortillas) (matched: Tortilla, corn)",
  "Tacos (matched: Tortilla, corn)",
  "Tacos with corn tortillas or flour (matched: Tortilla, corn)",
  "Corn tortillas: 2 or flour tortillas (matched: Tortilla, corn)",
  "Corn tortillas or wheat-free tortillas (matched: Tortilla, corn)",
  "Tamari: 15g. Or regular. (matched: Soy sauce made from soy (tamari))",
  "Tamari (sub soy sauce) (matched: Soy sauce made from soy (tamari))",
  "Tamari (sub regular) (matched: Soy sauce made from soy (tamari))",
  "Tamari, or soy (matched: Soy sauce made from soy (tamari))",
  "Tamari or coconut aminos (matched: Soy sauce made from soy (tamari))",
  "Tamari (wheat-free soy sauce) (matched: Soy sauce made from soy (tamari))",
  "Wheat-free tamari: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari: 15g (matched: Soy sauce made from soy (tamari) with wheat)",
  "Tamari: 15g (matched: Soy sauce, tamari)",
  "Tamari: 15g (matched: Tamari soy sauce)",
  "Tamari: 15g (matched: Soy sauce made from soy (tamari), low sodium)",
  "Tamari: 15g (matched: Soy sauce made from soy (tamari)) and teriyaki",
  "Tamari marinade: 15g (matched: Soy sauce made from soy (tamari))",
  "Tamari glaze with honey (matched: Soy sauce made from soy (tamari))",
  "Tamari dressing (matched: Soy sauce made from soy (tamari))",
  "Tamari almonds: 30g (matched: Soy sauce made from soy (tamari))",
];


// Round 5 (adversarial review of 145011ee, NOT READY): every relaxation goes through one gate (relaxGate, sole food, recordReadsGf), and record words come off one at a time.
describe("12. the relaxation gate: the reviewer's inputs and the listed must-block lines", () => {
  const ALLERGY = /^\[(wheat or gluten|wheat|soy|peanut|dairy|egg|sesame|fish|shellfish|tree nut)\]\s*(.*)$/;
  const verdict = (raw: string) => {
    const m = ALLERGY.exec(raw);
    return checkLines([m ? m[2] : raw], { allergies: [m ? m[1] : "wheat or gluten"] }).length > 0;
  };
  it(`${REVIEW_BLOCK.length} inputs are blocked`, () => {
    for (const l of REVIEW_BLOCK) expect(verdict(l), `should be blocked: ${l}`).toBe(true);
  });
  it(`${REVIEW_PASS.length} inputs pass (each an approved relaxation through the gate, or a line master passed)`, () => {
    for (const l of REVIEW_PASS) expect(verdict(l), `should pass: ${l}`).toBe(false);
  });
  it("H1: tamari relaxes only for a pure tamari line through the gate", () => {
    expectBlocked([
      "Gluten-free tamari (if available) (matched: Soy sauce made from soy (tamari))",
      "Tamari (gluten-free optional) (matched: Soy sauce made from soy (tamari))",
      "Tamari or regular: 15g (matched: Soy sauce made from soy (tamari))",
      "Tamari: 15g. Or regular. (matched: Soy sauce made from soy (tamari))",
      "Tamari, any kind (matched: Soy sauce made from soy (tamari))",
      "Tamari (sub regular) (matched: Soy sauce made from soy (tamari))",
      "Tamari (or regular soy) (matched: Soy sauce made from soy (tamari))",
      "Tamari or light soy (matched: Soy sauce made from soy (tamari))",
      "Tamari, or soy (matched: Soy sauce made from soy (tamari))",
      "Low-sodium soy, tamari (matched: Soy sauce made from soy (tamari))",
      "Tamari or soya sauce (matched: Soy sauce made from soy (tamari))",
      "Tamari or soysauce (matched: Soy sauce made from soy (tamari))",
      "Tamari or Kikkoman (matched: Soy sauce made from soy (tamari))",
      "Tamari or Maggi (matched: Soy sauce made from soy (tamari))",
      "Tamari or oyster sauce (matched: Soy sauce made from soy (tamari))",
      "Tamari or ponzu (matched: Soy sauce made from soy (tamari))",
      "Tamari or Worcestershire (matched: Soy sauce made from soy (tamari))",
      "Tamari-style sauce (matched: Soy sauce made from soy (tamari))",
      "Ponzu, not tamari (matched: Soy sauce made from soy (tamari))",
      "Sauce, tamari-free (matched: Soy sauce made from soy (tamari))",
      "Tamari marinade (matched: Soy sauce made from soy (tamari))",
      "Tamari glaze with honey (matched: Soy sauce made from soy (tamari))",
      "Tamari dressing (matched: Soy sauce made from soy (tamari))",
      "Tamari almonds: 30g (matched: Soy sauce made from soy (tamari))",
      "Soya sauce: 15g",
      "Soysauce: 15g",
    ]);
    expectPass(["Gluten-free tamari: 15g (matched: Soy sauce made from soy (tamari))", "GF tamari sauce: 1 tbsp (matched: Soy sauce made from soy (tamari))"]);
    for (const l of ["Soya sauce: 15g", "Soysauce: 15g"]) expect(checkLines([l], { allergies: ["soy"] }).length, l).toBeGreaterThan(0);
  });
  it("H2/H3: a corn tortilla relaxes only through the gate, and the word-order rewrite only when 'corn' ends the food", () => {
    expectBlocked([
      "Corn tortillas (if available) (matched: Tortilla, corn)",
      "Corn tortillas (gluten-free optional) (matched: Tortilla, corn)",
      "Corn tortillas or regular (matched: Tortilla, corn)",
      "Corn tortillas (or regular) (matched: Tortilla, corn)",
      "Corn tortillas, any kind (matched: Tortilla, corn)",
      "Corn tortillas or whatever you have (matched: Tortilla, corn)",
      "Corn tortillas or store-bought (matched: Tortilla, corn)",
      "Corn tortillas or Mission (matched: Tortilla, corn)",
      "Corn tortillas or mixed (matched: Tortilla, corn)",
      "Corn tortillas (or blend) (matched: Tortilla, corn)",
      "Corn tortillas or a blend (matched: Tortilla, corn)",
      "Corn tortillas (50/50) (matched: Tortilla, corn)",
      "Corn tortillas (half and half) (matched: Tortilla, corn)",
      "Corn tortillas (mixtas) (matched: Tortilla, corn)",
      "Corn tortillas: 2. Blended is fine. (matched: Tortilla, corn)",
      "Corn tortillas or regular",
      "Corn tortillas (if available): 2",
      "Tortillas, corn, beans, salsa",
      "Burrito bowl: rice, beans, tortillas, corn, salsa",
      "Tacos: chicken, tortillas, corn: 2",
      "Tortillas (corn, or regular): 2",
      "Tortillas (corn, mixed): 2",
      "Tortillas (corn, blend): 2",
      "Tortillas (corn, blended): 2",
      "Tortillas (corn, any): 2",
      "Tortillas (corn, if available): 2",
      "Tortillas (corn; else regular): 2",
      "Tortillas (corn) or regular: 2",
      "Tortillas, corn (half & half): 2",
      "Tortillas, corn (50% corn): 2",
      "Corn tortillas: 2 (matched: Tortilla, with corn)",
      "Corn tortilla chips (matched: Tortilla, corn)",
    ]);
    expectPass(["Tortillas, corn: 2 (matched: Tortilla, corn)", "Tortilla (corn): 1", "Corn tortillas with mixed greens (matched: Tortilla, corn)"]);
  });
  it("M1/M2: the record must itself read gluten-free (recordReadsGf) for pasta, bread, roll and named breads", () => {
    const bad = ["Not gluten free X", "Non-gluten-free X", "X, gluten free style", "X, gluten-free type", "X, gluten free (not certified)", "X, gluten free, may contain traces"];
    for (const b of bad) {
      expectBlocked([
        `Gluten-free spaghetti (matched: ${b.replace("X", "pasta")})`,
        `Gluten-free sourdough bread (matched: ${b.replace("X", "bread")})`,
        `Gluten-free burger bun (matched: ${b.replace("X", "roll")})`,
      ]);
    }
    expectBlocked(["Gluten-free naan (matched: Naan, not certified gluten-free)", "Gluten-free naan (matched: Naan, gluten-free style)"]);
  });
  it("L1: a record word comes off once; L4: wheat-free is wheat; L5: a grain English muffin record is read in full", () => {
    expectBlocked([
      "Gluten-free spaghetti (matched: Pasta, gluten free, and pasta, enriched)",
      "Gluten-free burger bun (matched: Roll, gluten free, and roll, white)",
      "Gluten-free sourdough bread (matched: Bread, gluten free and bread, white)",
      "Gluten-free burger bun (matched: Roll, gluten free, wheat-free)",
      "Wheat-free bread: 60g",
      "Gluten-free English muffin (matched: Muffin, English, whole grain)",
      "GF English muffin (matched: Muffin, English, multigrain)",
      "Gluten-free English muffin (matched: Muffins, English, mixed-grain)",
    ]);
  });
  it("NIT: a 5,000-character repeated tortilla line is read in linear time", () => {
    for (const s of ["Tortillas, corn (", "Tortillas (corn, ", "Tortilla, corn: 2 "]) {
      const line = s.repeat(Math.ceil(5000 / s.length)).slice(0, 5000);
      const t = performance.now();
      checkLines([line], celiac);
      expect(performance.now() - t, s).toBeLessThan(60);
    }
  });
});


// Round 6 (Dec 1, block-only): ponzu and doenjang are gluten and soy; barley miso and mugi miso are gluten; plain miso stays soy only.
describe("13. ponzu, doenjang and barley miso", () => {
  const hitsFor = (line: string, allergy: string) => checkLines([line], { allergies: [allergy] }).filter((h) => h.kind === "allergy").length > 0;
  it("ponzu and doenjang are gluten (a label right on them covers it) and always soy", () => {
    expectBlocked(["Ponzu: 15ml", "Ponzu sauce: 1 tbsp", "Doenjang: 15g", "Gluten-free sauce: 15ml (matched: Ponzu)", "Ponzu (if available): 15ml", "Tamari or ponzu: 15ml"]);
    expectPass(["Gluten-free ponzu: 15ml", "Gluten-free doenjang: 15g"]);
    for (const l of ["Ponzu: 15ml", "Gluten-free ponzu: 15ml", "Doenjang: 15g", "Gluten-free doenjang: 15g"]) expect(hitsFor(l, "soy"), l).toBe(true);
  });
  it("barley miso and mugi miso are gluten whatever the label says; plain miso is soy, not gluten", () => {
    expectBlocked(["Barley miso: 15g", "Mugi miso: 15g", "Gluten-free barley miso: 15g", "Gluten-free mugi miso: 15g", "Mugi miso (gluten-free): 15g", "Gluten-free miso (matched: Miso, barley)"]);
    expectPass(["Miso paste: 15g", "White miso: 1 tbsp"]);
    for (const l of ["Miso paste: 15g", "Mugi miso: 15g"]) expect(hitsFor(l, "soy"), l).toBe(true);
  });
});


// Round 6 (Dec 1 policy, verifier re-review): tamari is not always wheat-free. It is gluten, covered only by a gluten-free label ON it (front or closing), as its part's only
// food, through the relaxation gate; the tamari record relaxes only for such a line. It is always soy.
describe("14. tamari is gluten unless a gluten-free label sits on it", () => {
  const soy = (l: string) => checkLines([l], { allergies: ["soy"] }).filter((h) => h.kind === "allergy").length > 0;
  const T = "(matched: Soy sauce made from soy (tamari))";
  it("unlabelled tamari, and every tamari dish or flavoured food the matcher prices as the plain food, block for celiac and flag soy", () => {
    const lines = [
      "Tamari: 15g",
      "Tamari sauce: 1 tbsp",
      "Low-sodium tamari: 15g",
      `Tamari: 15g ${T}`,
      `Tamari sauce: 1 tbsp ${T}`,
      `Low-sodium tamari: 15g ${T}`,
      "Tamari almonds: 30g (matched: Nuts, almonds)",
      "Tamari-roasted almonds: 30g (matched: Nuts, almonds, dry roasted)",
      "Tamari roasted cashews: 30g (matched: Nuts, cashew nuts, dry roasted)",
      "Tamari baked tofu: 100g (matched: Tofu, firm)",
      "Tamari glazed salmon: 150g (matched: Fish, salmon, Atlantic, cooked)",
      "Tamari salmon fillet: 150g (matched: Fish, salmon, Atlantic, cooked)",
      "Tamari chicken thighs: 150g (matched: Chicken, thigh, meat only, cooked)",
      "Tamari chicken breast: 150g (matched: Chicken, breast, meat only, cooked)",
      "Tamari edamame: 100g (matched: Edamame, frozen, prepared)",
      "Gluten-free tamari almonds: 30g (matched: Nuts, almonds)",
      "Tamari (gluten-free) roasted cashews: 30g (matched: Nuts, cashew nuts, dry roasted)",
      "Gluten-free tamari (if available): 15g",
      "GF tamari or coconut aminos",
      "Tamari or coconut aminos: 1 tbsp",
      "Beef stir-fry with tamari and rice",
    ];
    expectBlocked(lines);
    for (const l of lines) expect(soy(l), `soy: ${l}`).toBe(true);
  });
  it("a gluten-free label on the tamari (front or closing) passes gluten through the gate, and still flags soy", () => {
    const lines = [
      "Gluten-free tamari: 15g",
      "GF tamari: 15g",
      "Certified gluten-free tamari: 1 tbsp",
      "Tamari (gluten-free): 15g",
      "Gluten-free tamari sauce: 1 tbsp",
      "Tamari (gluten-free soy sauce): 15g",
      "Gluten-free soy sauce (tamari): 1 tbsp",
      `Gluten-free tamari: 15g ${T}`,
      `GF tamari: 15g ${T}`,
      `Tamari (gluten-free): 15g ${T}`,
      `Certified gluten-free tamari: 1 tbsp ${T}`,
    ];
    expectPass(lines);
    for (const l of lines) expect(soy(l), `soy: ${l}`).toBe(true);
  });
  it("a labelled soy sauce matched to plain soy sauce still passes through the same-food cover; matched to tamari it does not", () => {
    expectPass(["GF soy sauce: 15g (matched: Soy sauce)", "Gluten-free soy sauce: 15g (matched: Soy sauce)"]);
    expectBlocked([`Gluten-free soy sauce: 15g ${T}`, `Gluten-free tamari: 15g (matched: Soy sauce made from soy and wheat (shoyu))`]);
  });
});


// Round 7 (adversarial re-review of d89329aa, NOT READY): the gate is an ALLOWLIST. A relaxed line holds only the label, the food's own words, an amount, a few harmless
// descriptors and a separate "with X" part; a relaxed record holds only its food words, "gluten free" and plain USDA descriptors. Every input of in5-in7 is a fixture
// (lib/fixtures/gluten-review-r7.json, with the verdict reviewed by hand; in6 runs the earlier inputs for every other allergen).
describe("15. the allowlist gate: the reviewer's in5-in7 inputs and the listed lines", () => {
  const ALLERGY = /^\[(wheat or gluten|wheat|soy|peanut|dairy|egg|sesame|fish|shellfish|tree nut)\]\s*(.*)$/;
  const verdict = (raw: string) => {
    const m = ALLERGY.exec(raw);
    return checkLines([m ? m[2] : raw], { allergies: [m ? m[1] : "wheat or gluten"] }).length > 0;
  };
  it(`${R7.block.length} inputs are blocked`, () => {
    for (const l of R7.block) expect(verdict(l), `should be blocked: ${l}`).toBe(true);
  });
  it(`${R7.pass.length} inputs pass`, () => {
    for (const l of R7.pass) expect(verdict(l), `should pass: ${l}`).toBe(false);
  });
  it("(1) a relaxed line holds only allowlisted words: every other word means no relaxation", () => {
    for (const extra of ["classic", "traditional", "plain", "pantry", "Barilla", "when you can", "what you have", "on hand", "multigrain", "store brand", "for the kids"]) {
      expectBlocked([
        `Gluten-free penne (${extra}) (matched: Pasta, gluten free)`,
        `Gluten-free burger bun (${extra}) (matched: Roll, gluten free)`,
        `Gluten-free English muffin (${extra}) (matched: Muffin, English)`,
        `Gluten-free sourdough bread (${extra}) (matched: Bread, gluten free)`,
        `Corn tortillas (${extra}): 2 (matched: Tortilla, corn)`,
        `Gluten-free tamari (${extra}): 15g (matched: Soy sauce made from soy (tamari))`,
      ]);
    }
    for (const extra of ["dual grain", "fifty-fifty", "60-40", "combination", "part corn", "mixtos", "Mission Super Soft"]) expectBlocked([`Corn tortillas (${extra}): 2 (matched: Tortilla, corn)`]);
    expectPass([
      "Gluten-free penne (cooked): 150g (matched: Pasta, gluten free)",
      "Gluten-free penne (with grilled chicken) (matched: Pasta, gluten free)",
      "Gluten-free wrap (large) (matched: Sandwich wrap, NFS)",
      "Corn tortillas (6-inch, soft): 2 (matched: Tortilla, corn)",
      "Gluten-free burger buns, toasted: 2 (matched: Roll, gluten free)",
    ]);
  });
  it("(2) a relaxed record holds only its food words, gluten free and plain USDA descriptors", () => {
    for (const extra of ["gluten free-ish", "gluten free option", "gluten free alternative", "gluten free claim", "gluten free, cross-contact possible", "gluten free, shared facility",
      "gluten free, made on shared lines", "gluten free, lookalike", "gluten free inspired", "gluten free version", "gluten free (except)", "gluten free style", "gluten free type",
      "gluten free, may contain wheat", "not gluten free", "gluten free, multigrain", "gluten free, sweet"]) {
      expectBlocked([
        `Gluten-free penne (matched: Pasta, ${extra})`,
        `Gluten-free burger bun (matched: Roll, ${extra})`,
        `Gluten-free sourdough bread (matched: Bread, ${extra})`,
        `Gluten-free udon (matched: Noodles, udon, ${extra})`,
      ]);
    }
    expectPass([
      "Gluten-free penne (matched: Pasta, gluten-free, corn, dry)",
      "Gluten-free penne (matched: Pasta, gluten free, brown rice, cooked)",
      "Gluten-free udon (matched: Noodles, udon, gluten free)",
      "Gluten-free ramen (matched: Ramen noodles, gluten free)",
      "Gluten-free soba noodles (matched: Noodles, soba, gluten free)",
      "Gluten-free soba noodles (matched: Soba noodles, gluten free)",
      "Gluten-free soba (matched: Noodles, soba, gluten free)",
    ]);
  });
  it("H1: no soy rides along with a relaxation; light, dark and bare condiment soy are soy sauce", () => {
    expectBlocked([
      "Gluten-free tamari, soy: 15g (matched: Soy sauce made from soy (tamari))",
      "Gluten-free tamari soy: 15g (matched: Soy sauce made from soy (tamari))",
      "Soy, gluten-free tamari: 15g (matched: Soy sauce made from soy (tamari))",
      "Gluten-free tamari and soy: 15g",
      "Gluten-free tamari (light soy): 15g (matched: Soy sauce made from soy (tamari))",
      "Gluten-free tamari (dark soy): 15g (matched: Soy sauce made from soy (tamari))",
      "Gluten-free ramen with soy (matched: Ramen noodles, gluten free)",
      "Light soy: 1 tbsp",
      "Dark soy: 1 tbsp",
    ]);
    // soy the food is not soy sauce
    expectPass(["Soy milk: 250ml", "Tofu (firm): 100g", "Edamame: 100g"]);
  });
  it("H3: '&' and '+' join two foods, never the safe phrase 'corn flour'", () => {
    expectBlocked([
      "Corn tortillas (white corn & flour): 2 (matched: Tortilla, corn)",
      "Corn tortillas (corn + flour): 2 (matched: Tortilla, corn)",
      "Corn tortillas (white corn & flour): 2",
      "Corn tortillas (masa & flour): 2 (matched: Tortilla, corn)",
      "Corn & flour tortillas: 2",
    ]);
  });
  it("M3: the word-order rewrite needs ': <amount>' or the end of the line after 'corn'", () => {
    expectBlocked(["Tortillas, corn 1 cup, black beans 100g", "Tortillas, corn 2, beans 100g", "Tortillas, corn: 2, beans, salsa", "Tortillas (corn, 6 inch): 2 (matched: Tortilla, corn)"]);
    expectPass(["Tortillas, corn: 2", "Tortillas, corn", "Tortilla (corn): 1", "2 Tortillas, corn: 2"]);
  });
  it("LOW: a duplicate record word is read; NIT: 'Tamari GF', 'Tamari gluten free', 'Tamari [gluten-free]' are closing labels", () => {
    expectBlocked(["Corn tortillas (matched: Tortilla, corn, tortilla)", "Corn tortillas (matched: Tortilla, corn, plain, tortilla)", "Gluten-free penne (matched: Pasta, gluten free, pastas)"]);
    expectPass([
      "Tamari GF (matched: Soy sauce made from soy (tamari))",
      "Tamari gluten free (matched: Soy sauce made from soy (tamari))",
      "Tamari [gluten-free]: 15g (matched: Soy sauce made from soy (tamari))",
      "Tamari sauce GF: 15g",
    ]);
  });
  it("the hedge phrases block an unmatched line too", () => {
    expectBlocked([
      "Gluten-free penne (when on hand)",
      "Gluten-free penne (what you have)",
      "Gluten-free penne (when you can)",
      "Gluten-free oats (if you can find them): 40g",
      "Gluten-free bread (whatever's on hand): 60g",
    ]);
  });
});


// Round 8 (adversarial re-review of 612db907, NOT READY): a "with X" part beside a relaxed record must be a plain food that is not gluten (WITH_SAFE_WORDS); breaded, battered and
// flour-thickened foods and wheat seasonings are gluten words; two numbers in a bracket are a ratio; the record allowlist is tighter. Every input of in8 is a fixture.
describe("16. round 8: the with-part allowlist, new gluten words, ratios and the record", () => {
  const ALLERGY = /^\[(wheat or gluten|wheat|soy|peanut|dairy|egg|sesame|fish|shellfish|tree nut)\]\s*(.*)$/;
  const verdict = (raw: string) => {
    const m = ALLERGY.exec(raw);
    return checkLines([m ? m[2] : raw], { allergies: [m ? m[1] : "wheat or gluten"] }).length > 0;
  };
  it(`${R8.block.length} in8 inputs are blocked and ${R8.pass.length} pass`, () => {
    for (const l of R8.block) expect(verdict(l), `should be blocked: ${l}`).toBe(true);
    for (const l of R8.pass) expect(verdict(l), `should pass: ${l}`).toBe(false);
  });
  it("HIGH (a): beside a relaxed record, every 'with X' food must be plain and not gluten", () => {
    const sides = [
      "breading", "gravy", "roux", "bechamel", "béchamel sauce", "stuffing", "cream of mushroom soup", "Alfredo", "BBQ sauce", "oyster sauce", "Worcestershire", "miso",
      "surimi", "seasoning packet", "bouillon", "brewer's yeast", "licorice", "a splash of soy", "soy glaze", "soy", "pesto", "GF meatballs", "turkey meatballs", "sausage",
      "hot dog", "veggie burger", "falafel", "chorizo", "carnitas", "crispy chicken", "fried chicken", "chicken tenders", "chicken nuggets", "fish sticks", "onion rings",
      "schnitzel", "meatloaf", "mole", "enchilada sauce", "broth", "dashi", "soup base", "sauce",
    ];
    for (const s of sides) {
      expectBlocked([
        `Gluten-free penne with ${s} (matched: Pasta, gluten free)`,
        `Gluten-free burger bun with ${s} (matched: Roll, gluten free)`,
        `Corn tortillas with ${s} (matched: Tortilla, corn)`,
        `Gluten-free wrap with ${s} (matched: Sandwich wrap, NFS)`,
        `Gluten-free udon with ${s} (matched: Noodles, udon, gluten free)`,
      ]);
    }
    expectPass([
      "Gluten-free penne with grilled chicken and broccoli (matched: Pasta, gluten free)",
      "Gluten-free penne with olive oil, garlic and parmesan (matched: Pasta, gluten free)",
      "Gluten-free burger bun with lettuce and tomato (matched: Roll, gluten free)",
      "Corn tortillas with black beans, rice and avocado (matched: Tortilla, corn)",
      "Corn tortillas with mixed greens (matched: Tortilla, corn)",
      "Gluten-free wrap with turkey and spinach (matched: Sandwich wrap, NFS)",
      "Gluten-free English muffin with butter and jam (matched: Muffin, English)",
    ]);
  });
  it("HIGH (b): breaded, battered and flour-thickened foods and wheat seasonings are gluten on an unmatched line too", () => {
    expectBlocked([
      "Breading: 20g", "Beer battered cod", "Battered fish: 150g", "Gravy: 60ml", "Roux: 1 tbsp", "Bechamel: 100ml", "Béchamel sauce: 100ml", "Stuffing: 100g", "Pork schnitzel",
      "Chicken nuggets: 6", "Chicken tenders: 3", "Fish sticks: 4", "Onion rings: 6", "Meatloaf: 150g", "Cream of mushroom soup: 1 can", "Cream of chicken soup: 1 cup",
      "Oyster sauce: 1 tbsp", "Worcestershire sauce: 1 tsp", "Bouillon cube: 1", "Ramen seasoning packet", "Soup base: 1 tbsp", "Brewer's yeast: 1 tbsp", "Licorice: 30g",
      "Surimi: 100g", "Soy glaze: 1 tbsp", "Rice with a splash of soy", "Gluten-free penne with gravy", "GF bun with breading",
    ]);
    // plain miso stays soy only; the borderline foods are not gluten words (they block only beside a relaxed record)
    expectPass(["Miso paste: 15g", "Veggie burger patty", "Chorizo: 50g", "Falafel: 3", "Pork sausage: 1 link", "Hot dog (beef)", "Chicken breast: 150g"]);
  });
  it("MEDIUM: two numbers in a bracket are a ratio, so no relaxation", () => {
    for (const r of ["60 40", "70 30", "2:1", "2 1", "1x1", "50/50"]) expectBlocked([`Corn tortillas (${r}): 2 (matched: Tortilla, corn)`, `Beans on corn tortillas (${r})`]);
    expectPass(["Corn tortillas (2 pieces) (matched: Tortilla, corn)", "Corn tortillas (6 inch): 2 (matched: Tortilla, corn)"]);
  });
  it("LOW: the record allowlist: 'without' only in 'without added salt', no duplicate food word, no 'to bake'", () => {
    expectBlocked([
      "Gluten-free penne (matched: Pasta, gluten free, without gluten free)",
      "Gluten-free penne (matched: Pasta, without gluten free)",
      "Gluten-free penne (matched: Pasta, gluten free to bake)",
      "Gluten-free soba (matched: Noodles, soba, gluten free, soba)",
      "Gluten-free udon (matched: Noodles, udon, ramen, gluten free)",
      "Gluten-free penne (matched: Pasta, gluten free, pasta, enriched)",
      "Corn tortillas (matched: Tortilla, corn, without)",
    ]);
    expectPass(["Corn tortillas (matched: Tortillas, ready-to-bake or -fry, corn, without added salt)", "Gluten-free penne (matched: Pasta, gluten free, rice)"]);
  });
  it("LOW: '&' and '+' read as 'and' with single spaces, in linear time at 50,000 characters", () => {
    expectBlocked(["Corn&flour tortillas: 2", "Corn+flour tortillas: 2", "Corn tortillas (white corn&flour): 2"]);
    for (const s of ["Tortillas, corn (", "Corn & flour + ", "Gluten-free penne with gravy and ", "Tamari (gluten-free soy sauce) ", "(60 40) ", "cream of mushroom soup "]) {
      const line = s.repeat(Math.ceil(50000 / s.length)).slice(0, 50000);
      const t = performance.now();
      checkLines([line], celiac);
      expect(performance.now() - t, s).toBeLessThan(400);
    }
  });
});


// Round 9 (re-review of d183fe71): a dish made of safe words beside a relaxed record ("chicken parmesan", "orange chicken") is no plain food; gluten dishes by name are gluten
// words; two plain numbers in a row are a ratio anywhere. Every input of in9 is a fixture.
describe("17. round 9: protein dishes beside a relaxed record, dish names, ratios", () => {
  const ALLERGY = /^\[(wheat or gluten|wheat|soy|peanut|dairy|egg|sesame|fish|shellfish|tree nut)\]\s*(.*)$/;
  const verdict = (raw: string) => {
    const m = ALLERGY.exec(raw);
    return checkLines([m ? m[2] : raw], { allergies: [m ? m[1] : "wheat or gluten"] }).length > 0;
  };
  it(`${R9.block.length} in9 inputs are blocked and ${R9.pass.length} pass`, () => {
    for (const l of R9.block) expect(verdict(l), `should be blocked: ${l}`).toBe(true);
    for (const l of R9.pass) expect(verdict(l), `should pass: ${l}`).toBe(false);
  });
  it("1: a protein beside a relaxed record takes only a plain cooking or cutting word before it, and no dish word after it, in every later sentence too", () => {
    const dishes = [
      "chicken parmesan", "parmesan chicken", "chicken parm", "orange chicken", "orange beef", "lemon chicken", "honey chicken", "honey garlic chicken", "pepper steak",
      "ginger beef", "garlic shrimp", "butter chicken", "sesame chicken", "sweet chicken", "chicken marsala", "chicken piccata", "chicken katsu", "cheese steak",
    ];
    for (const d of dishes) {
      expectBlocked([
        `Gluten-free penne with ${d} (matched: Pasta, gluten free)`,
        `Gluten-free udon with ${d} (matched: Noodles, udon, gluten free)`,
        `Corn tortillas with ${d} (matched: Tortilla, corn)`,
        `Gluten-free wrap with chicken. ${d}. (matched: Sandwich wrap, NFS)`,
      ]);
    }
    expectPass([
      "Gluten-free penne with grilled chicken (matched: Pasta, gluten free)",
      "Gluten-free bun with ground beef (matched: Roll, gluten free)",
      "Gluten-free wrap with sliced turkey and lettuce (matched: Sandwich wrap, NFS)",
      "Corn tortillas with shredded chicken and cheese (matched: Tortilla, corn)",
      "Gluten-free udon with tofu and broccoli (matched: Noodles, udon, gluten free)",
    ]);
    // ("boneless" and "skinless" are not on the with-part allowlist, so they stay blocked as on d183fe71)
    expectBlocked(["Gluten-free bun with boneless skinless chicken (matched: Roll, gluten free)"]);
  });
  it("2: the gluten dishes are gluten words on an unmatched line too", () => {
    expectBlocked([
      "Chicken parmesan: 200g", "Parmesan chicken: 200g", "Chicken parmigiana", "Eggplant parmigiana", "Veal parmigiana", "Eggplant parmesan", "Chicken parm", "Veal parm",
      "Eggplant parm", "Orange chicken: 150g", "Orange beef: 150g", "General Tso's chicken", "General Tso chicken", "Sesame chicken", "Sweet and sour chicken",
      "Sweet & sour pork", "Chicken katsu", "Tonkatsu", "Shrimp tempura", "Chicken fried steak", "Country fried steak",
    ]);
    // the NIT: one label covers the two-word food "chicken nuggets"; "Beef tenders" stays blocked
    expectPass(["Gluten-free chicken nuggets: 150g"]);
    expectBlocked(["Beef tenders: 150g", "Chicken nuggets: 150g"]);
  });
  it("3: any two plain numbers in a row with no unit (any bracket or none), or two in one bracket, mean no relaxation and no safe phrase", () => {
    expectBlocked([
      "Corn tortillas [60 40]: 2 (matched: Tortilla, corn)",
      "Corn tortillas, 60 40: 2 (matched: Tortilla, corn)",
      "Corn tortillas 60 40 (matched: Tortilla, corn)",
      "Corn tortillas (60 corn 40) (matched: Tortilla, corn)",
      "Corn tortillas (60 40 blend) (matched: Tortilla, corn)",
      "Corn tortillas 60 40",
      "Beans on corn tortillas [60 40]",
    ]);
    expectPass(["Corn tortillas: 2 (60 g) (matched: Tortilla, corn)", "Corn tortillas (2, 60g) (matched: Tortilla, corn)"]);
  });
});
