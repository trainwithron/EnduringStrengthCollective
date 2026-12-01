import { describe, expect, it } from "vitest";
import { checkLines } from "./allergen-check";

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
      "Tortillas (corn, 6 inch): 2 (matched: Tortilla, corn)",
      "Gluten-free corn tortillas: 2 (matched: Tortilla, corn)",
      "Corn tortillas (gluten-free): 2 (matched: Tortillas, ready-to-bake or -fry, corn)",
      "Tortillas, corn (gluten-free): 2 (matched: Tortilla, corn)",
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
      "Tamari: 15g (matched: Soy sauce made from soy (tamari))",
      "Tamari (gluten-free soy sauce): 15g (matched: Soy sauce made from soy (tamari))",
      "Gluten-free soy sauce: 15g (matched: Soy sauce made from soy (tamari))",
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
      "Gluten-free tamari (if available) (matched: Soy sauce made from soy (tamari)) or soy sauce",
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
    expectPass(["Gluten-free meatballs: 150g", "Meatballs (gluten-free): 150g", "Gluten-free spaghetti and gluten-free meatballs (matched: Pasta, gluten free)"]);
  });
});

describe("9. corn tortillas beside other mixed foods, and gluten-free sourdough bread", () => {
  it("a mix word on another food does not void the corn tortilla", () => {
    expectPass([
      "Corn tortillas with mixed greens (matched: Tortilla, corn)",
      "Corn tortillas: 2. Mixed berries on the side (matched: Tortilla, corn)",
      "Corn tortillas and a mixed salad (matched: Tortillas, ready-to-bake or -fry, corn)",
    ]);
    expectBlocked([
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
      "Wheat-free tamari: 15g",
    ]);
  });
});
