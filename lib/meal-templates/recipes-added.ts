// Recipes added after the meal audit (Nov 30, items 5, 9 and 12): the vegan library could not fill a four-meal day (one meal empty all week,
// every day 21 percent under), keto ran out of meals (the same few featured all week), and once every portion is held to a sensible amount
// for one sitting (portions.ts) the biggest everyday targets need a dish with two carb sources instead of 900 g of potato or melon. Every food
// is a row of the USDA food table (food-table.ts), so the macros are worked out exactly as for Ron's own recipes; each formula aims its
// protein, carb and fat sources at the slot's target and the scaler (scale.ts) lands it or skips it. The preparation sentence names only the
// lines that print at that size.
import { FOOD_DENSITY as D, UNIT_WEIGHT_G } from "./food-table";
import { riceCakes, toOz } from "./render";
import type { TemplateRecipe } from "./types";

type Part = string | false;
const parts = (xs: Part[]): string[] => xs.filter((x): x is string => typeof x === "string");
const andList = (xs: Part[]): string => {
  const l = parts(xs);
  return l.length <= 1 ? l.join("") : l.length === 2 ? `${l[0]} and ${l[1]}` : `${l.slice(0, -1).join(", ")}, and ${l[l.length - 1]}`;
};
const after = (lead: string, xs: Part[]): string => (parts(xs).length ? ` ${lead} ${andList(xs)}.` : "");
const tsp = (g: number) => `${(g / 4.5).toFixed(1)} tsp`;
const pos = (n: number) => Math.max(0, n);

// Canned tuna can hide soy: several big US brands pack it with "vegetable broth (contains soy)". Every canned-tuna recipe says so in its preparation
// (code review, Dec 1). The rule that keeps canned tuna from a soy allergy lives in the allergen check itself.
export const TUNA_LABEL_NOTE = " Use tuna packed in water or olive oil with no added broth (many brands add soy broth); check the label.";
// Quinoa is gluten-free but often packed alongside wheat: every quinoa recipe says to use a certified one (code review, Dec 1).
export const QUINOA_LABEL_NOTE = " Use certified gluten-free quinoa.";
// Some tempeh is made with barley or other grains: every tempeh recipe says to use plain soy tempeh labelled gluten-free (code review, Dec 1).
export const TEMPEH_LABEL_NOTE = " Use plain soy tempeh labelled gluten-free.";
// A protein-powder side shake is worth drinking only from about a third of a scoop: below 10 g the shake is left out and the dish's other parts
// carry the protein (code review, Dec 1).
export const SHAKE_MIN_G = 10;

// Two of the celiac-safe vegan dinners (code review, Dec 1) are served at lunch too: a small high-protein day had no gluten-free vegan lunch.
// One formula each, shared by the lunch and the dinner.
const garlicTofuBroccoli: TemplateRecipe["build"] = (p, c, f) => {
  const broccoliG = 150;
  const tofuG = Math.round(Math.min((p * 0.8) / D.tofu_extra_firm.protein, (f * 0.9) / D.tofu_extra_firm.fat));
  const edamameG = Math.round(pos(p - tofuG * D.tofu_extra_firm.protein - broccoliG * D.broccoli_raw.protein) / D.edamame.protein);
  const riceG = Math.round(pos(c - broccoliG * D.broccoli_raw.carbs - tofuG * D.tofu_extra_firm.carbs - edamameG * D.edamame.carbs) / D.jasmine_rice_dry.carbs);
  const oilG = Math.round(pos(f - tofuG * D.tofu_extra_firm.fat - edamameG * D.edamame.fat - broccoliG * D.broccoli_raw.fat - riceG * D.jasmine_rice_dry.fat));
  return [
    { text: `<strong>Preparation:</strong> Stir-fry the cubed tofu${edamameG > 10 ? ", shelled edamame" : ""} and broccoli${oilG > 2 ? " in olive oil" : ""} with minced garlic.${riceG > 10 ? " Serve over the jasmine rice." : ""}` },
    { name: "Extra Firm Tofu", category: "proteins", qty: tofuG, unit: "g", text: `<strong>Extra Firm Tofu:</strong> ${tofuG}g ${toOz(tofuG)}` },
    { name: "Broccoli Florets", category: "produce", qty: broccoliG, unit: "g", text: `<strong>Broccoli Florets:</strong> ${broccoliG}g` },
    { name: "Edamame", category: "proteins", qty: edamameG, unit: "g", text: edamameG > 10 ? `<strong>Edamame (Shelled):</strong> ${edamameG}g` : `` },
    { name: "Jasmine White Rice", category: "starches", qty: riceG, unit: "g", text: riceG > 10 ? `<strong>Jasmine Rice (Dry):</strong> ${riceG}g` : `` },
    { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
  ];
};
const lentilTofuSpinach: TemplateRecipe["build"] = (p, c, f) => {
  const spinachG = 80;
  const lentilG = Math.round(Math.min(300, pos(c - spinachG * D.spinach_raw.carbs) / D.lentils_cooked.carbs));
  const tofuG = Math.round(pos(p - lentilG * D.lentils_cooked.protein - spinachG * D.spinach_raw.protein) / D.tofu_extra_firm.protein);
  const oilG = Math.round(pos(f - tofuG * D.tofu_extra_firm.fat - lentilG * D.lentils_cooked.fat - spinachG * D.spinach_raw.fat));
  return [
    { text: `<strong>Preparation:</strong> Pan-sear the cubed tofu${oilG > 2 ? " in olive oil" : ""}, then add the cooked lentils and wilt in the spinach.` },
    { name: "Lentils (Cooked)", category: "starches", qty: lentilG, unit: "g", text: `<strong>Lentils (Cooked):</strong> ${lentilG}g` },
    { name: "Extra Firm Tofu", category: "proteins", qty: tofuG, unit: "g", text: `<strong>Extra Firm Tofu:</strong> ${tofuG}g ${toOz(tofuG)}` },
    { name: "Fresh Spinach", category: "produce", qty: spinachG, unit: "g", text: `<strong>Fresh Spinach:</strong> ${spinachG}g` },
    { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
  ];
};

// Soy-free vegan mains (code review, Dec 1): a celiac vegan with a soy allergy had no lunch or dinner at all, because every gluten-free vegan
// main was tofu, tempeh or edamame. Lentils or chickpeas carry the carbs and part of the protein, a pea protein side shake the rest; no gluten,
// soy, peanut or tree nut. One formula each, served at lunch and at dinner.
const lentilPumpkinSeedBowl: TemplateRecipe["build"] = (p, c, f) => {
  const spinachG = 60;
  const lentilG = Math.round(Math.min(300, (c * 0.6) / D.lentils_cooked.carbs));
  const potatoG = Math.round(Math.min(300, pos(c - lentilG * D.lentils_cooked.carbs - spinachG * D.spinach_raw.carbs) / D.sweet_potato_raw.carbs));
  const seedG = Math.round(Math.min(40, pos(f - lentilG * D.lentils_cooked.fat - 0.02 * p) / D.pumpkin_seeds.fat));
  const oilG = Math.round(pos(f - lentilG * D.lentils_cooked.fat - seedG * D.pumpkin_seeds.fat - 0.02 * p));
  // Unflavoured pea protein stirred into the warm lentils carries the rest of the protein (any amount from 6 g: it is part of the dish, not a shake).
  const powderG = Math.round(
    pos(p - lentilG * D.lentils_cooked.protein - potatoG * D.sweet_potato_raw.protein - spinachG * D.spinach_raw.protein - seedG * D.pumpkin_seeds.protein) / D.pea_protein.protein
  );
  return [
    { text: `<strong>Preparation:</strong> Warm the cooked lentils${powderG > 5 ? " and stir in the unflavored pea protein" : ""}, then toss with the spinach${potatoG > 10 ? " and roasted sweet potato" : ""}${oilG > 2 ? " in olive oil" : ""}.${seedG > 2 ? " Top with pumpkin seeds." : ""}` },
    { name: "Lentils (Cooked)", category: "starches", qty: lentilG, unit: "g", text: `<strong>Lentils (Cooked):</strong> ${lentilG}g` },
    { name: "Fresh Spinach", category: "produce", qty: spinachG, unit: "g", text: `<strong>Fresh Spinach:</strong> ${spinachG}g` },
    { name: "Sweet Potato", category: "starches", qty: potatoG, unit: "g", text: potatoG > 10 ? `<strong>Sweet Potato (Raw):</strong> ${potatoG}g` : `` },
    { name: "Pumpkin Seeds", category: "fats", qty: seedG, unit: "g", text: seedG > 2 ? `<strong>Pumpkin Seeds:</strong> ${seedG}g` : `` },
    { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
    { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG > 5 ? `<strong>Pea Protein Isolate (Stirred In):</strong> ${powderG}g` : `` },
  ];
};
const chickpeaPepperBowl: TemplateRecipe["build"] = (p, c, f) => {
  const pepperG = 80;
  const zucchiniG = 80;
  const vegC = pepperG * D.bell_pepper_raw.carbs + zucchiniG * D.zucchini_raw.carbs;
  const chickpeaG = Math.round(Math.min(300, (c * 0.6) / D.chickpeas_cooked.carbs));
  const riceG = Math.round(pos(c - vegC - chickpeaG * D.chickpeas_cooked.carbs) / D.jasmine_rice_dry.carbs);
  const oilG = Math.round(pos(f - chickpeaG * D.chickpeas_cooked.fat - riceG * D.jasmine_rice_dry.fat - 0.02 * p));
  const powderG = Math.max(SHAKE_MIN_G, Math.round(
    pos(p - chickpeaG * D.chickpeas_cooked.protein - riceG * D.jasmine_rice_dry.protein - pepperG * D.bell_pepper_raw.protein - zucchiniG * D.zucchini_raw.protein) / D.pea_protein.protein
  ));
  return [
    { text: `<strong>Preparation:</strong> Roast the chickpeas, bell pepper and zucchini${oilG > 2 ? " in olive oil" : ""} at 425°F until the chickpeas crisp.${riceG > 10 ? " Serve over the jasmine rice." : ""}${powderG >= SHAKE_MIN_G ? " Drink the pea protein on the side." : ""}` },
    { name: "Chickpeas (Cooked)", category: "starches", qty: chickpeaG, unit: "g", text: `<strong>Chickpeas (Cooked):</strong> ${chickpeaG}g` },
    { name: "Bell Pepper", category: "produce", qty: pepperG, unit: "g", text: `<strong>Bell Pepper:</strong> ${pepperG}g` },
    { name: "Zucchini", category: "produce", qty: zucchiniG, unit: "g", text: `<strong>Zucchini:</strong> ${zucchiniG}g` },
    { name: "Jasmine White Rice", category: "starches", qty: riceG, unit: "g", text: riceG > 10 ? `<strong>Jasmine Rice (Dry):</strong> ${riceG}g` : `` },
    { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
    { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG >= SHAKE_MIN_G ? `<strong>Pea Protein Isolate (Side Shake):</strong> ${powderG}g` : `` },
  ];
};

export const ADDED_RECIPES: TemplateRecipe[] = [
  // --- VEGAN BREAKFAST ---
  {
    id: "b_pb_protein_oats_vegan", name: "Peanut Butter Protein Oats & Banana", slot: "breakfast", archetypes: ["vegan", "vegetarian"], keywords: ["oats", "peanut butter", "banana", "vegan"],
    build: (p, c, f) => {
      const milkG = 200;
      const net = pos(c - milkG * D.milk_soy_unsweet.carbs);
      const oatsG = Math.round((net * 0.75) / D.rolled_oats_dry.carbs);
      const bananaG = Math.round((net * 0.25) / D.banana_raw.carbs);
      const pbG = Math.round(pos(f - milkG * D.milk_soy_unsweet.fat - oatsG * D.rolled_oats_dry.fat) / D.peanut_butter_nat.fat);
      const powderG = Math.round(pos(p - milkG * D.milk_soy_unsweet.protein - oatsG * D.rolled_oats_dry.protein - pbG * D.peanut_butter_nat.protein - bananaG * D.banana_raw.protein) / D.pea_protein.protein);
      return [
        { text: `<strong>Preparation:</strong> Cook the rolled oats in soy milk${powderG > 5 ? " and stir in the pea protein" : ""}.${after("Top with", [bananaG > 10 && "sliced banana", pbG > 2 && "peanut butter"])}` },
        { name: "Unsweetened Soy Milk", category: "dairy", qty: milkG, unit: "g", text: `<strong>Unsweetened Soy Milk:</strong> ${milkG}g` },
        { name: "Rolled Oats (Dry)", category: "starches", qty: oatsG, unit: "g", text: `<strong>Rolled Oats (Dry):</strong> ${oatsG}g` },
        { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG > 5 ? `<strong>Pea Protein Isolate:</strong> ${powderG}g` : `` },
        { name: "Banana", category: "produce", qty: bananaG, unit: "g", text: bananaG > 10 ? `<strong>Banana:</strong> ${bananaG}g` : `` },
        { name: "Natural Peanut Butter", category: "fats", qty: pbG, unit: "g", text: pbG > 2 ? `<strong>Peanut Butter:</strong> ${pbG}g` : `` },
      ];
    },
  },
  {
    id: "b_berry_chia_overnight_oats_vegan", name: "Berry Chia Overnight Oats", slot: "breakfast", archetypes: ["vegan", "vegetarian"], keywords: ["oats", "chia", "berries", "vegan"],
    build: (p, c, f) => {
      const milkG = 200;
      const berryG = Math.round((c * 0.3) / D.berries_mixed.carbs);
      // Oats carry most of the carbs; the chia (about 40 percent carbs) and the powder carry some too, so the oats are what is left.
      const oatsFirst = pos(c - milkG * D.milk_almond_unsweet.carbs - berryG * D.berries_mixed.carbs) / D.rolled_oats_dry.carbs;
      const chiaG = Math.min(25, Math.round(pos(f - milkG * D.milk_almond_unsweet.fat - oatsFirst * D.rolled_oats_dry.fat - 0.03 * p) / D.chia_seeds.fat));
      const powderG = Math.round(pos(p - milkG * D.milk_almond_unsweet.protein - oatsFirst * D.rolled_oats_dry.protein - chiaG * D.chia_seeds.protein) / D.plant_protein.protein);
      const oatsG = Math.round(pos(c - milkG * D.milk_almond_unsweet.carbs - berryG * D.berries_mixed.carbs - chiaG * D.chia_seeds.carbs - powderG * D.plant_protein.carbs) / D.rolled_oats_dry.carbs);
      return [
        { text: `<strong>Preparation:</strong> Stir ${andList(["the rolled oats", chiaG > 2 && "chia seeds", powderG > 5 && "plant protein"])} into the almond milk and refrigerate overnight.${after("Top with", [berryG > 10 && "mixed berries"])}` },
        { name: "Unsweetened Almond Milk", category: "dairy", qty: milkG, unit: "g", text: `<strong>Unsweetened Almond Milk:</strong> ${milkG}g` },
        { name: "Rolled Oats (Dry)", category: "starches", qty: oatsG, unit: "g", text: `<strong>Rolled Oats (Dry):</strong> ${oatsG}g` },
        { name: "Plant Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG > 5 ? `<strong>Plant Protein:</strong> ${powderG}g` : `` },
        { name: "Chia Seeds", category: "fats", qty: chiaG, unit: "g", text: chiaG > 2 ? `<strong>Chia Seeds:</strong> ${chiaG}g` : `` },
        { name: "Mixed Berries", category: "produce", qty: berryG, unit: "g", text: berryG > 10 ? `<strong>Mixed Berries:</strong> ${berryG}g` : `` },
      ];
    },
  },
  {
    id: "b_tofu_black_bean_burrito_vegan", name: "Tofu & Black Bean Breakfast Burrito", slot: "breakfast", archetypes: ["vegan", "vegetarian"], keywords: ["tofu", "black beans", "burrito", "vegan"],
    build: (p, c, f) => {
      const pepperG = 60;
      const wraps = Math.min(2, Math.max(1, Math.round((c * 0.5) / D.whole_wheat_wrap.carbs)));
      const beanG = Math.round(pos(c - wraps * D.whole_wheat_wrap.carbs - pepperG * D.bell_pepper_raw.carbs) / D.black_beans_cooked.carbs);
      const tofuG = Math.round(pos(p - wraps * D.whole_wheat_wrap.protein - beanG * D.black_beans_cooked.protein) / D.tofu_extra_firm.protein);
      const avoG = Math.round(pos(f - wraps * D.whole_wheat_wrap.fat - tofuG * D.tofu_extra_firm.fat) / D.avocado_hass.fat);
      return [
        { text: `<strong>Preparation:</strong> Crumble the tofu and pan-sear it with the diced bell pepper.${beanG > 10 ? " Warm the black beans." : ""} Fill the ${wraps > 1 ? "wraps" : "wrap"}${avoG > 5 ? " and add sliced avocado" : ""}.` },
        { name: "Whole Wheat Wrap", category: "starches", qty: wraps, unit: "wraps", text: `<strong>Whole Wheat Wrap:</strong> ${wraps}` },
        { name: "Extra Firm Tofu", category: "proteins", qty: tofuG, unit: "g", text: `<strong>Extra Firm Tofu:</strong> ${tofuG}g ${toOz(tofuG)}` },
        { name: "Black Beans (Cooked)", category: "starches", qty: beanG, unit: "g", text: beanG > 10 ? `<strong>Black Beans (Cooked):</strong> ${beanG}g` : `` },
        { name: "Bell Pepper", category: "produce", qty: pepperG, unit: "g", text: `<strong>Bell Pepper (Diced):</strong> ${pepperG}g` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
      ];
    },
  },

  // --- VEGAN LUNCH ---
  {
    id: "l_sesame_tofu_seitan_stir_fry_vegan", name: "Sesame Tofu, Seitan & Broccoli Stir-Fry", slot: "lunch", archetypes: ["vegan", "vegetarian"], keywords: ["tofu", "seitan", "broccoli", "stir-fry", "vegan"],
    build: (p, c, f) => {
      const broccoliG = 150;
      const pepperG = 80;
      const vegP = broccoliG * D.broccoli_raw.protein + pepperG * D.bell_pepper_raw.protein;
      const riceG = Math.round(pos(c - broccoliG * D.broccoli_raw.carbs - pepperG * D.bell_pepper_raw.carbs) / D.brown_rice_dry.carbs);
      // Tofu carries what its fat allows; seitan (lean) carries the rest of the protein.
      const tofuG = Math.round(Math.min(pos(p - vegP - riceG * D.brown_rice_dry.protein) * 0.6 / D.tofu_extra_firm.protein, (f * 0.8) / D.tofu_extra_firm.fat));
      const seitanG = Math.round(pos(p - vegP - riceG * D.brown_rice_dry.protein - tofuG * D.tofu_extra_firm.protein) / D.seitan.protein);
      const oilG = pos(f - tofuG * D.tofu_extra_firm.fat - seitanG * D.seitan.fat - riceG * D.brown_rice_dry.fat);
      return [
        { text: `<strong>Preparation:</strong> Press and cube the tofu, slice the seitan, and stir-fry both with the broccoli and bell pepper${oilG > 2 ? " in sesame oil" : ""}.${riceG > 10 ? " Serve over brown rice." : ""}` },
        { name: "Extra Firm Tofu", category: "proteins", qty: tofuG, unit: "g", text: `<strong>Extra Firm Tofu:</strong> ${tofuG}g ${toOz(tofuG)}` },
        { name: "Seitan", category: "proteins", qty: seitanG, unit: "g", text: `<strong>Seitan (Sliced):</strong> ${seitanG}g ${toOz(seitanG)}` },
        { name: "Broccoli Florets", category: "produce", qty: broccoliG, unit: "g", text: `<strong>Broccoli Florets:</strong> ${broccoliG}g` },
        { name: "Bell Pepper", category: "produce", qty: pepperG, unit: "g", text: `<strong>Bell Pepper (Sliced):</strong> ${pepperG}g` },
        { name: "Brown Rice (Dry)", category: "starches", qty: riceG, unit: "g", text: riceG > 10 ? `<strong>Brown Rice (Dry):</strong> ${riceG}g` : `` },
        { name: "Sesame Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Sesame Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },
  {
    id: "l_tempeh_lentil_quinoa_bowl_vegan", name: "Tempeh, Lentil & Quinoa Bowl", slot: "lunch", archetypes: ["vegan", "vegetarian"], keywords: ["tempeh", "lentils", "quinoa", "vegan"],
    build: (p, c, f) => {
      const spinachG = 60;
      const lentilG = Math.round((c * 0.5) / D.lentils_cooked.carbs);
      const quinoaG = Math.round(pos(c - lentilG * D.lentils_cooked.carbs - spinachG * D.spinach_raw.carbs) / D.quinoa_dry.carbs);
      const tempehG = Math.round(pos(p - lentilG * D.lentils_cooked.protein - quinoaG * D.quinoa_dry.protein - spinachG * D.spinach_raw.protein) / D.tempeh_organic.protein);
      const oilG = pos(f - tempehG * D.tempeh_organic.fat - quinoaG * D.quinoa_dry.fat - lentilG * D.lentils_cooked.fat);
      return [
        { text: `<strong>Preparation:</strong> Cook the quinoa and warm the lentils. Pan-sear cubed tempeh until golden. Toss everything with the baby spinach${oilG > 2 ? " and olive oil" : ""}.${QUINOA_LABEL_NOTE}${TEMPEH_LABEL_NOTE}` },
        { name: "Organic Tempeh", category: "proteins", qty: tempehG, unit: "g", text: `<strong>Tempeh (Cubed):</strong> ${tempehG}g ${toOz(tempehG)}` },
        { name: "Lentils (Cooked)", category: "starches", qty: lentilG, unit: "g", text: `<strong>Lentils (Cooked):</strong> ${lentilG}g` },
        { name: "Dry Quinoa", category: "starches", qty: quinoaG, unit: "g", text: `<strong>Quinoa (Dry):</strong> ${quinoaG}g` },
        { name: "Baby Spinach", category: "produce", qty: spinachG, unit: "g", text: `<strong>Baby Spinach:</strong> ${spinachG}g` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },
  {
    id: "l_smashed_chickpea_tofu_wrap_vegan", name: "Smashed Chickpea & Tofu Wrap", slot: "lunch", archetypes: ["vegan", "vegetarian"], keywords: ["chickpeas", "tofu", "wrap", "vegan"],
    build: (p, c, f) => {
      const spinachG = 40;
      const wraps = Math.min(2, Math.max(1, Math.round((c * 0.45) / D.whole_wheat_wrap.carbs)));
      const chickpeaG = Math.round(pos(c - wraps * D.whole_wheat_wrap.carbs - spinachG * D.spinach_raw.carbs) / D.chickpeas_cooked.carbs);
      const baseP = wraps * D.whole_wheat_wrap.protein + chickpeaG * D.chickpeas_cooked.protein + spinachG * D.spinach_raw.protein;
      const baseF = wraps * D.whole_wheat_wrap.fat + chickpeaG * D.chickpeas_cooked.fat;
      const tofuG = Math.round(Math.min(pos(p - baseP) / D.tofu_extra_firm.protein, pos(f - baseF) / D.tofu_extra_firm.fat));
      const powderG = Math.round(pos(p - baseP - tofuG * D.tofu_extra_firm.protein) / D.pea_protein.protein);
      const avoG = Math.round(pos(f - baseF - tofuG * D.tofu_extra_firm.fat) / D.avocado_hass.fat);
      return [
        { text: `<strong>Preparation:</strong> Smash the chickpeas with crumbled tofu${avoG > 5 ? " and avocado" : ""}. Spread inside the ${wraps > 1 ? "wraps" : "wrap"} with baby spinach and roll up.${powderG >= SHAKE_MIN_G ? " Drink the pea protein on the side." : ""}` },
        { name: "Whole Wheat Wrap", category: "starches", qty: wraps, unit: "wraps", text: `<strong>Whole Wheat Wrap:</strong> ${wraps}` },
        { name: "Chickpeas (Cooked)", category: "starches", qty: chickpeaG, unit: "g", text: `<strong>Chickpeas (Cooked):</strong> ${chickpeaG}g` },
        { name: "Extra Firm Tofu", category: "proteins", qty: tofuG, unit: "g", text: `<strong>Extra Firm Tofu:</strong> ${tofuG}g ${toOz(tofuG)}` },
        { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG >= SHAKE_MIN_G ? `<strong>Pea Protein Isolate (Side Shake):</strong> ${powderG}g` : `` },
        { name: "Baby Spinach", category: "produce", qty: spinachG, unit: "g", text: `<strong>Baby Spinach:</strong> ${spinachG}g` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
      ];
    },
  },
  {
    id: "l_tempeh_edamame_sweet_potato_vegan", name: "Tempeh, Edamame & Sweet Potato Bowl", slot: "lunch", archetypes: ["vegan", "vegetarian"], keywords: ["tempeh", "edamame", "sweet potato", "vegan"],
    build: (p, c, f) => {
      const kaleG = 50;
      const edamameG = Math.round(Math.min(150, (p * 0.3) / D.edamame.protein));
      const potatoG = Math.round(pos(c - edamameG * D.edamame.carbs - kaleG * D.kale_raw.carbs) / D.sweet_potato_raw.carbs);
      const tempehG = Math.round(pos(p - edamameG * D.edamame.protein - potatoG * D.sweet_potato_raw.protein - kaleG * D.kale_raw.protein) / D.tempeh_organic.protein);
      const oilG = pos(f - tempehG * D.tempeh_organic.fat - edamameG * D.edamame.fat - kaleG * D.kale_raw.fat);
      return [
        { text: `<strong>Preparation:</strong> Roast cubed sweet potato. Pan-sear sliced tempeh and warm the shelled edamame. Serve over kale${oilG > 2 ? " tossed in olive oil" : ""}.${TEMPEH_LABEL_NOTE}` },
        { name: "Organic Tempeh", category: "proteins", qty: tempehG, unit: "g", text: `<strong>Tempeh (Sliced):</strong> ${tempehG}g ${toOz(tempehG)}` },
        { name: "Edamame", category: "proteins", qty: edamameG, unit: "g", text: `<strong>Edamame (Shelled):</strong> ${edamameG}g` },
        { name: "Sweet Potato", category: "starches", qty: potatoG, unit: "g", text: `<strong>Sweet Potato (Raw):</strong> ${potatoG}g` },
        { name: "Kale", category: "produce", qty: kaleG, unit: "g", text: `<strong>Kale:</strong> ${kaleG}g` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },

  // --- VEGAN DINNER ---
  {
    id: "d_crispy_tofu_lentils_sweet_potato_vegan", name: "Crispy Tofu, Lentils & Roasted Sweet Potato", slot: "dinner", archetypes: ["vegan", "vegetarian"], keywords: ["tofu", "lentils", "sweet potato", "vegan"],
    build: (p, c, f) => {
      const beansG = 100;
      const lentilG = Math.round((c * 0.4) / D.lentils_cooked.carbs);
      const potatoG = Math.round(pos(c - lentilG * D.lentils_cooked.carbs - beansG * D.green_beans_raw.carbs) / D.sweet_potato_raw.carbs);
      const baseP = lentilG * D.lentils_cooked.protein + potatoG * D.sweet_potato_raw.protein + beansG * D.green_beans_raw.protein;
      const tofuG = Math.round(Math.min(pos(p - baseP) / D.tofu_extra_firm.protein, (f * 0.9) / D.tofu_extra_firm.fat));
      const seitanG = Math.round(pos(p - baseP - tofuG * D.tofu_extra_firm.protein) / D.seitan.protein);
      const oilG = pos(f - tofuG * D.tofu_extra_firm.fat - seitanG * D.seitan.fat - lentilG * D.lentils_cooked.fat);
      return [
        { text: `<strong>Preparation:</strong> Roast cubed sweet potato and the green beans. Pan-fry pressed tofu${seitanG > 10 ? " and sliced seitan" : ""} until crisp${oilG > 2 ? " in olive oil" : ""}. Serve over the warm lentils.` },
        { name: "Extra Firm Tofu", category: "proteins", qty: tofuG, unit: "g", text: `<strong>Extra Firm Tofu:</strong> ${tofuG}g ${toOz(tofuG)}` },
        { name: "Seitan", category: "proteins", qty: seitanG, unit: "g", text: seitanG > 10 ? `<strong>Seitan (Sliced):</strong> ${seitanG}g` : `` },
        { name: "Lentils (Cooked)", category: "starches", qty: lentilG, unit: "g", text: `<strong>Lentils (Cooked):</strong> ${lentilG}g` },
        { name: "Sweet Potato", category: "starches", qty: potatoG, unit: "g", text: `<strong>Sweet Potato (Raw):</strong> ${potatoG}g` },
        { name: "Green Beans", category: "produce", qty: beansG, unit: "g", text: `<strong>Green Beans:</strong> ${beansG}g` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },
  {
    id: "d_peanut_tempeh_rice_bowl_vegan", name: "Peanut Tempeh & Brown Rice Bowl", slot: "dinner", archetypes: ["vegan", "vegetarian"], keywords: ["tempeh", "peanut", "rice", "vegan"],
    build: (p, c, f) => {
      const broccoliG = 120;
      const riceG = Math.round(pos(c - broccoliG * D.broccoli_raw.carbs) / D.brown_rice_dry.carbs);
      const baseP = riceG * D.brown_rice_dry.protein + broccoliG * D.broccoli_raw.protein;
      const tempehG = Math.round(Math.min(pos(p - baseP) / D.tempeh_organic.protein, (f * 0.85) / D.tempeh_organic.fat));
      const seitanG = Math.round(pos(p - baseP - tempehG * D.tempeh_organic.protein) / D.seitan.protein);
      const pbG = Math.round(pos(f - tempehG * D.tempeh_organic.fat - seitanG * D.seitan.fat - riceG * D.brown_rice_dry.fat) / D.peanut_butter_nat.fat);
      return [
        { text: `<strong>Preparation:</strong> Cook the brown rice and steam the broccoli. Pan-sear sliced tempeh${seitanG > 10 ? " and seitan" : ""}${pbG > 2 ? ", then toss with peanut butter" : ""}. Serve over the rice.${TEMPEH_LABEL_NOTE}` },
        { name: "Organic Tempeh", category: "proteins", qty: tempehG, unit: "g", text: `<strong>Tempeh (Sliced):</strong> ${tempehG}g ${toOz(tempehG)}` },
        { name: "Seitan", category: "proteins", qty: seitanG, unit: "g", text: seitanG > 10 ? `<strong>Seitan (Sliced):</strong> ${seitanG}g` : `` },
        { name: "Brown Rice (Dry)", category: "starches", qty: riceG, unit: "g", text: `<strong>Brown Rice (Dry):</strong> ${riceG}g` },
        { name: "Broccoli Florets", category: "produce", qty: broccoliG, unit: "g", text: `<strong>Broccoli Florets:</strong> ${broccoliG}g` },
        { name: "Natural Peanut Butter", category: "fats", qty: pbG, unit: "g", text: pbG > 2 ? `<strong>Peanut Butter (Sauce):</strong> ${pbG}g` : `` },
      ];
    },
  },
  {
    id: "d_tofu_seitan_bok_choy_stir_fry_vegan", name: "Tofu, Seitan & Bok Choy Stir-Fry", slot: "dinner", archetypes: ["vegan", "vegetarian"], keywords: ["tofu", "seitan", "bok choy", "stir-fry", "vegan"],
    build: (p, c, f) => {
      const bokChoyG = 150;
      const pepperG = 100;
      const vegP = bokChoyG * D.bok_choy_raw.protein + pepperG * D.bell_pepper_raw.protein;
      const vegC = bokChoyG * D.bok_choy_raw.carbs + pepperG * D.bell_pepper_raw.carbs;
      // A low-carb plate when the target is (the vegetables alone), brown rice when there are carbs to fill.
      const riceG = Math.round(pos(c - vegC) / D.brown_rice_dry.carbs);
      const tofuG = Math.round(Math.min(pos(p - vegP - riceG * D.brown_rice_dry.protein) * 0.6 / D.tofu_extra_firm.protein, (f * 0.8) / D.tofu_extra_firm.fat));
      const seitanG = Math.round(pos(p - vegP - riceG * D.brown_rice_dry.protein - tofuG * D.tofu_extra_firm.protein) / D.seitan.protein);
      const oilG = pos(f - tofuG * D.tofu_extra_firm.fat - seitanG * D.seitan.fat - riceG * D.brown_rice_dry.fat);
      return [
        { text: `<strong>Preparation:</strong> Stir-fry cubed tofu and sliced seitan until browned, then add the bok choy and bell pepper${oilG > 2 ? " with sesame oil" : ""}.${riceG > 10 ? " Serve over brown rice." : ""}` },
        { name: "Extra Firm Tofu", category: "proteins", qty: tofuG, unit: "g", text: `<strong>Extra Firm Tofu:</strong> ${tofuG}g ${toOz(tofuG)}` },
        { name: "Seitan", category: "proteins", qty: seitanG, unit: "g", text: `<strong>Seitan (Sliced):</strong> ${seitanG}g ${toOz(seitanG)}` },
        { name: "Bok Choy", category: "produce", qty: bokChoyG, unit: "g", text: `<strong>Bok Choy:</strong> ${bokChoyG}g` },
        { name: "Bell Pepper", category: "produce", qty: pepperG, unit: "g", text: `<strong>Bell Pepper (Sliced):</strong> ${pepperG}g` },
        { name: "Brown Rice (Dry)", category: "starches", qty: riceG, unit: "g", text: riceG > 10 ? `<strong>Brown Rice (Dry):</strong> ${riceG}g` : `` },
        { name: "Sesame Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Sesame Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },

  // --- VEGAN SNACK ---
  {
    id: "s_edamame_pumpkin_seeds_vegan", name: "Edamame & Pumpkin Seed Crunch", slot: "snack", archetypes: ["vegan", "vegetarian"], keywords: ["edamame", "pumpkin seeds", "vegan"],
    build: (p, c, f) => {
      const edamameG = Math.round(Math.min(200, pos(c) / D.edamame.carbs));
      const seedG = Math.round(pos(f - edamameG * D.edamame.fat) / D.pumpkin_seeds.fat);
      const powderG = Math.round(pos(p - edamameG * D.edamame.protein - seedG * D.pumpkin_seeds.protein) / D.pea_protein.protein);
      return [
        { text: `<strong>Preparation:</strong> Roast the shelled edamame until crisp${seedG > 2 ? " and toss with pumpkin seeds" : ""}.${powderG >= SHAKE_MIN_G ? " Drink the pea protein on the side." : ""}` },
        { name: "Edamame", category: "proteins", qty: edamameG, unit: "g", text: `<strong>Edamame (Shelled):</strong> ${edamameG}g` },
        { name: "Pumpkin Seeds", category: "fats", qty: seedG, unit: "g", text: seedG > 2 ? `<strong>Pumpkin Seeds:</strong> ${seedG}g` : `` },
        { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG >= SHAKE_MIN_G ? `<strong>Pea Protein Isolate (Side Shake):</strong> ${powderG}g` : `` },
      ];
    },
  },
  {
    id: "s_banana_pb_smoothie_vegan", name: "Banana Peanut Butter Smoothie", slot: "snack", archetypes: ["vegan", "vegetarian"], keywords: ["smoothie", "banana", "peanut butter", "vegan"],
    build: (p, c, f) => {
      const milkG = 250;
      const bananaG = Math.round(pos(c - milkG * D.milk_soy_unsweet.carbs) / D.banana_raw.carbs);
      const pbG = Math.round(pos(f - milkG * D.milk_soy_unsweet.fat) / D.peanut_butter_nat.fat);
      const powderG = Math.round(pos(p - milkG * D.milk_soy_unsweet.protein - bananaG * D.banana_raw.protein - pbG * D.peanut_butter_nat.protein) / D.pea_protein.protein);
      return [
        { text: `<strong>Preparation:</strong> Blend ${andList([powderG > 5 && "the pea protein", "the banana", pbG > 2 && "peanut butter"])} with cold soy milk and ice.` },
        { name: "Unsweetened Soy Milk", category: "dairy", qty: milkG, unit: "g", text: `<strong>Unsweetened Soy Milk:</strong> ${milkG}g` },
        { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG > 5 ? `<strong>Pea Protein Isolate:</strong> ${powderG}g` : `` },
        { name: "Banana", category: "produce", qty: bananaG, unit: "g", text: `<strong>Banana:</strong> ${bananaG}g` },
        { name: "Natural Peanut Butter", category: "fats", qty: pbG, unit: "g", text: pbG > 2 ? `<strong>Peanut Butter:</strong> ${pbG}g` : `` },
      ];
    },
  },
  {
    id: "s_edamame_apple_almonds_vegan", name: "Edamame, Apple & Almonds", slot: "snack", archetypes: ["vegan", "vegetarian"], keywords: ["edamame", "apple", "almonds", "vegan"],
    build: (p, c, f) => {
      const edamameG = Math.round(Math.min(200, (p * 0.8) / D.edamame.protein));
      const almondG = Math.round(pos(f - edamameG * D.edamame.fat) / D.almonds_raw.fat);
      const appleG = Math.round(pos(c - edamameG * D.edamame.carbs - almondG * D.almonds_raw.carbs) / D.apple_raw.carbs);
      const powderG = Math.round(pos(p - edamameG * D.edamame.protein - almondG * D.almonds_raw.protein) / D.plant_protein.protein);
      return [
        { text: `<strong>Preparation:</strong> Warm or chill the shelled edamame.${after("Serve with", [appleG > 10 && "apple slices", almondG > 2 && "raw almonds"])}${powderG >= SHAKE_MIN_G ? " Drink the plant protein on the side." : ""}` },
        { name: "Edamame", category: "proteins", qty: edamameG, unit: "g", text: `<strong>Edamame (Shelled):</strong> ${edamameG}g` },
        { name: "Plant Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG >= SHAKE_MIN_G ? `<strong>Plant Protein (Side Shake):</strong> ${powderG}g` : `` },
        { name: "Raw Apple", category: "produce", qty: appleG, unit: "g", text: appleG > 10 ? `<strong>Apple:</strong> ${appleG}g` : `` },
        { name: "Raw Almonds", category: "fats", qty: almondG, unit: "g", text: almondG > 2 ? `<strong>Raw Almonds:</strong> ${almondG}g` : `` },
      ];
    },
  },

  // --- KETO BREAKFAST ---
  {
    id: "b_spinach_avocado_scramble_keto", name: "Spinach & Avocado Egg Scramble", slot: "breakfast", archetypes: ["keto"], keywords: ["egg", "spinach", "avocado", "keto"],
    build: (p, c, f) => {
      const spinachG = 40;
      const eggs = Math.min(4, Math.max(2, Math.round((f * 0.45) / D.egg_whole_large.fat)));
      const whitesG = Math.round(pos(p - eggs * D.egg_whole_large.protein - spinachG * D.spinach_raw.protein) / D.egg_whites_liquid.protein);
      const avoG = Math.round(Math.min(pos(c - spinachG * D.spinach_raw.carbs - eggs * D.egg_whole_large.carbs) / D.avocado_hass.carbs, pos(f - eggs * D.egg_whole_large.fat) / D.avocado_hass.fat));
      const butterG = pos(f - eggs * D.egg_whole_large.fat - avoG * D.avocado_hass.fat);
      return [
        { text: `<strong>Preparation:</strong> Scramble the whole eggs${whitesG > 10 ? " with the egg whites" : ""} and wilt in the baby spinach${butterG > 2 ? " in butter" : ""}. Serve with sliced avocado.` },
        { name: "Whole Eggs", category: "proteins", qty: eggs, unit: "large", text: `<strong>Whole Eggs:</strong> ${eggs} large` },
        { name: "Liquid Egg Whites", category: "proteins", qty: whitesG, unit: "g", text: whitesG > 10 ? `<strong>Liquid Egg Whites:</strong> ${whitesG}g` : `` },
        { name: "Baby Spinach", category: "produce", qty: spinachG, unit: "g", text: `<strong>Baby Spinach:</strong> ${spinachG}g` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
        { name: "Grass-Fed Butter", category: "fats", qty: butterG, unit: "g", text: butterG > 2 ? `<strong>Butter:</strong> ${tsp(butterG)}` : `` },
      ];
    },
  },
  {
    id: "b_turkey_eggs_avocado_keto", name: "Turkey, Eggs & Avocado Breakfast Plate", slot: "breakfast", archetypes: ["keto"], keywords: ["turkey", "egg", "avocado", "keto"],
    build: (p, c, f) => {
      const eggs = 2;
      const turkeyG = Math.round(pos(p - eggs * D.egg_whole_large.protein) / D.ground_turkey_93_7.protein);
      const avoG = Math.round(Math.min(pos(c - eggs * D.egg_whole_large.carbs) / D.avocado_hass.carbs, pos(f - eggs * D.egg_whole_large.fat - turkeyG * D.ground_turkey_93_7.fat) / D.avocado_hass.fat));
      const oilG = pos(f - eggs * D.egg_whole_large.fat - turkeyG * D.ground_turkey_93_7.fat - avoG * D.avocado_hass.fat);
      return [
        { text: `<strong>Preparation:</strong> Brown the ground turkey${oilG > 2 ? " in olive oil" : ""} and fry the eggs in the same pan. Serve with sliced avocado.` },
        { name: "93/7 Ground Turkey", category: "proteins", qty: turkeyG, unit: "g", text: `<strong>93/7 Ground Turkey (Raw):</strong> ${turkeyG}g ${toOz(turkeyG)}` },
        { name: "Whole Eggs", category: "proteins", qty: eggs, unit: "large", text: `<strong>Whole Eggs:</strong> ${eggs} large` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },

  // --- KETO LUNCH ---
  {
    id: "l_salmon_avocado_salad_keto", name: "Seared Salmon & Avocado Salad", slot: "lunch", archetypes: ["keto"], keywords: ["salmon", "avocado", "salad", "fish", "keto"],
    build: (p, c, f) => {
      const romaineG = 100;
      const salmonG = Math.round(pos(p - romaineG * D.romaine_lettuce.protein) / D.salmon_raw.protein);
      const avoG = Math.round(Math.min(pos(c - romaineG * D.romaine_lettuce.carbs) / D.avocado_hass.carbs, pos(f - salmonG * D.salmon_raw.fat) / D.avocado_hass.fat));
      const oilG = Math.min(25, pos(f - salmonG * D.salmon_raw.fat - avoG * D.avocado_hass.fat));
      return [
        { text: `<strong>Preparation:</strong> Pan-sear the salmon and flake it over chopped romaine with sliced avocado.${oilG > 2 ? " Dress with olive oil." : ""}` },
        { name: "Atlantic Salmon", category: "proteins", qty: salmonG, unit: "g", text: `<strong>Atlantic Salmon:</strong> ${salmonG}g ${toOz(salmonG)}` },
        { name: "Romaine Lettuce", category: "produce", qty: romaineG, unit: "g", text: `<strong>Romaine Lettuce:</strong> ${romaineG}g` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },
  {
    id: "l_chicken_thigh_broccoli_butter_keto", name: "Chicken Thigh & Broccoli Butter Skillet", slot: "lunch", archetypes: ["keto"], keywords: ["chicken", "thigh", "broccoli", "keto"],
    build: (p, c, f) => {
      // Macadamias (the lowest-carb nut) carry the fat the butter cannot; the broccoli takes what carbs are left.
      const remFat0 = pos(f - (p / D.chicken_thigh.protein) * D.chicken_thigh.fat);
      const nutG = Math.round(pos(remFat0 - 25) / D.macadamia_raw.fat);
      const broccoliG = Math.round(Math.min(150, Math.max(50, pos(c - nutG * D.macadamia_raw.carbs) / D.broccoli_raw.carbs)));
      const chickenG = Math.round(pos(p - broccoliG * D.broccoli_raw.protein - nutG * D.macadamia_raw.protein) / D.chicken_thigh.protein);
      const butterG = Math.min(25, pos(f - chickenG * D.chicken_thigh.fat - nutG * D.macadamia_raw.fat));
      return [
        { text: `<strong>Preparation:</strong> Sear skinless chicken thighs in a skillet${butterG > 2 ? " with butter" : ""}, then add the broccoli and cook until tender.${nutG > 2 ? " Top with chopped macadamia nuts." : ""}` },
        { name: "Chicken Thigh", category: "proteins", qty: chickenG, unit: "g", text: `<strong>Chicken Thigh, Skinless (Raw):</strong> ${chickenG}g ${toOz(chickenG)}` },
        { name: "Broccoli Florets", category: "produce", qty: broccoliG, unit: "g", text: `<strong>Broccoli Florets:</strong> ${broccoliG}g` },
        { name: "Grass-Fed Butter", category: "fats", qty: butterG, unit: "g", text: butterG > 2 ? `<strong>Butter:</strong> ${tsp(butterG)}` : `` },
        { name: "Raw Macadamia Nuts", category: "fats", qty: nutG, unit: "g", text: nutG > 2 ? `<strong>Macadamia Nuts:</strong> ${nutG}g` : `` },
      ];
    },
  },
  {
    id: "l_tuna_egg_avocado_lettuce_bowl_keto", name: "Tuna, Egg & Avocado Lettuce Bowl", slot: "lunch", archetypes: ["keto"], keywords: ["tuna", "egg", "avocado", "fish", "keto"],
    build: (p, c, f) => {
      const romaineG = 60;
      // Hard-boiled eggs bring the fat lean tuna lacks; the avocado is held to the carbs; olive oil makes up the rest of the fat.
      const eggs = Math.min(3, Math.max(1, Math.round((f * 0.25) / D.egg_whole_large.fat)));
      const tunaG = Math.round(pos(p - eggs * D.egg_whole_large.protein - romaineG * D.romaine_lettuce.protein) / D.tuna_canned.protein);
      const avoG = Math.round(Math.min(pos(c - romaineG * D.romaine_lettuce.carbs - eggs * D.egg_whole_large.carbs) / D.avocado_hass.carbs, pos(f - eggs * D.egg_whole_large.fat - tunaG * D.tuna_canned.fat) / D.avocado_hass.fat));
      const oilG = Math.min(25, pos(f - eggs * D.egg_whole_large.fat - tunaG * D.tuna_canned.fat - avoG * D.avocado_hass.fat));
      return [
        { text: `<strong>Preparation:</strong> Flake the drained tuna over chopped romaine with sliced hard-boiled eggs and diced avocado.${oilG > 2 ? " Dress with olive oil." : ""}${TUNA_LABEL_NOTE}` },
        { name: "Canned Tuna", category: "proteins", qty: tunaG, unit: "g", text: `<strong>Canned Tuna (Drained):</strong> ${tunaG}g ${toOz(tunaG)}` },
        { name: "Hard-Boiled Eggs", category: "proteins", qty: eggs, unit: "large", text: `<strong>Hard-Boiled Eggs:</strong> ${eggs} large` },
        { name: "Romaine Lettuce", category: "produce", qty: romaineG, unit: "g", text: `<strong>Romaine Lettuce:</strong> ${romaineG}g` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },
  {
    id: "l_pork_chop_green_beans_keto", name: "Pork Chops & Buttered Green Beans", slot: "lunch", archetypes: ["keto"], keywords: ["pork", "pork chop", "green beans", "keto"],
    build: (p, c, f) => {
      const beansG = Math.round(Math.min(150, Math.max(50, (c * 0.9) / D.green_beans_raw.carbs)));
      const porkG = Math.round(pos(p - beansG * D.green_beans_raw.protein) / D.pork_chop.protein);
      const remFat = pos(f - porkG * D.pork_chop.fat);
      const butterG = Math.min(25, remFat);
      const walnutG = Math.round(pos(remFat - butterG) / D.walnuts_raw.fat);
      return [
        { text: `<strong>Preparation:</strong> Sear the pork chops${butterG > 2 ? " and toss the steamed green beans in butter" : " and steam the green beans"}.${walnutG > 2 ? " Scatter toasted walnuts over the beans." : ""}` },
        { name: "Pork Chop", category: "proteins", qty: porkG, unit: "g", text: `<strong>Pork Chop, Boneless (Raw):</strong> ${porkG}g ${toOz(porkG)}` },
        { name: "Green Beans", category: "produce", qty: beansG, unit: "g", text: `<strong>Green Beans:</strong> ${beansG}g` },
        { name: "Grass-Fed Butter", category: "fats", qty: butterG, unit: "g", text: butterG > 2 ? `<strong>Butter:</strong> ${tsp(butterG)}` : `` },
        { name: "Raw Walnuts", category: "fats", qty: walnutG, unit: "g", text: walnutG > 2 ? `<strong>Walnuts:</strong> ${walnutG}g` : `` },
      ];
    },
  },

  // --- KETO DINNER ---
  {
    id: "d_salmon_asparagus_keto", name: "Pan-Seared Salmon & Asparagus", slot: "dinner", archetypes: ["keto"], keywords: ["salmon", "asparagus", "fish", "keto"],
    build: (p, c, f) => {
      const asparagusG = Math.round(Math.min(200, Math.max(80, (c * 0.9) / D.asparagus_raw.carbs)));
      const salmonG = Math.round(pos(p - asparagusG * D.asparagus_raw.protein) / D.salmon_raw.protein);
      const butterG = Math.min(25, pos(f - salmonG * D.salmon_raw.fat));
      return [
        { text: `<strong>Preparation:</strong> Pan-sear the salmon skin side down. Roast the asparagus${butterG > 2 ? " and finish both with butter" : ""}.` },
        { name: "Atlantic Salmon", category: "proteins", qty: salmonG, unit: "g", text: `<strong>Atlantic Salmon:</strong> ${salmonG}g ${toOz(salmonG)}` },
        { name: "Asparagus", category: "produce", qty: asparagusG, unit: "g", text: `<strong>Asparagus:</strong> ${asparagusG}g` },
        { name: "Grass-Fed Butter", category: "fats", qty: butterG, unit: "g", text: butterG > 2 ? `<strong>Butter:</strong> ${tsp(butterG)}` : `` },
      ];
    },
  },
  {
    id: "d_ribeye_sauteed_spinach_keto", name: "Ribeye & Sautéed Spinach", slot: "dinner", archetypes: ["keto", "carnivore"], keywords: ["ribeye", "steak", "beef", "spinach", "keto"],
    build: (p, c, f) => {
      // On a carnivore target (no carbs) the spinach is left out and the plate is steak and butter.
      const spinachG = c > 2 ? Math.round(Math.min(150, Math.max(50, (c * 0.8) / D.spinach_raw.carbs))) : 0;
      const steakG = Math.round(pos(p - spinachG * D.spinach_raw.protein) / D.ribeye_steak.protein);
      const butterG = Math.min(25, pos(f - steakG * D.ribeye_steak.fat));
      return [
        { text: `<strong>Preparation:</strong> Sear the ribeye in a hot cast-iron skillet and let it rest.${spinachG > 0 ? ` Wilt the spinach in the pan${butterG > 2 ? " with butter" : ""}.` : butterG > 2 ? " Top with butter." : ""}` },
        { name: "Ribeye Steak", category: "proteins", qty: steakG, unit: "g", text: `<strong>Ribeye Steak (Raw):</strong> ${steakG}g ${toOz(steakG)}` },
        { name: "Fresh Spinach", category: "produce", qty: spinachG, unit: "g", text: spinachG > 0 ? `<strong>Fresh Spinach:</strong> ${spinachG}g` : `` },
        { name: "Grass-Fed Butter", category: "fats", qty: butterG, unit: "g", text: butterG > 2 ? `<strong>Butter:</strong> ${tsp(butterG)}` : `` },
      ];
    },
  },
  {
    id: "d_beef_cauliflower_skillet_keto", name: "Ground Beef & Cauliflower Skillet", slot: "dinner", archetypes: ["keto"], keywords: ["beef", "ground beef", "cauliflower", "keto"],
    build: (p, c, f) => {
      const cauliG = Math.round(Math.min(200, Math.max(80, (c * 0.9) / D.cauliflower_raw.carbs)));
      const beefG = Math.round(pos(p - cauliG * D.cauliflower_raw.protein) / D.ground_beef_80_20.protein);
      const oilG = Math.min(25, pos(f - beefG * D.ground_beef_80_20.fat));
      return [
        { text: `<strong>Preparation:</strong> Brown the ground beef, add chopped cauliflower${oilG > 2 ? " and olive oil" : ""}, and cook until the cauliflower is tender.` },
        { name: "80/20 Ground Beef", category: "proteins", qty: beefG, unit: "g", text: `<strong>80/20 Ground Beef (Raw):</strong> ${beefG}g ${toOz(beefG)}` },
        { name: "Cauliflower Florets", category: "produce", qty: cauliG, unit: "g", text: `<strong>Cauliflower Florets:</strong> ${cauliG}g` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },
  {
    id: "d_pork_roast_cabbage_keto", name: "Roast Pork Shoulder & Buttered Cabbage", slot: "dinner", archetypes: ["keto"], keywords: ["pork", "roast", "cabbage", "keto"],
    build: (p, c, f) => {
      const cabbageG = Math.round(Math.min(150, Math.max(60, (c * 0.9) / D.cabbage_green.carbs)));
      const porkG = Math.round(pos(p - cabbageG * D.cabbage_green.protein) / D.pork_roast.protein);
      const butterG = Math.min(25, pos(f - porkG * D.pork_roast.fat));
      return [
        { text: `<strong>Preparation:</strong> Slow-roast the pork shoulder and slice it. Sauté the shredded cabbage${butterG > 2 ? " in butter" : ""} until tender.` },
        { name: "Pork Shoulder Roast", category: "proteins", qty: porkG, unit: "g", text: `<strong>Pork Shoulder (Raw):</strong> ${porkG}g ${toOz(porkG)}` },
        { name: "Green Cabbage", category: "produce", qty: cabbageG, unit: "g", text: `<strong>Green Cabbage (Shredded):</strong> ${cabbageG}g` },
        { name: "Grass-Fed Butter", category: "fats", qty: butterG, unit: "g", text: butterG > 2 ? `<strong>Butter:</strong> ${tsp(butterG)}` : `` },
      ];
    },
  },
  {
    id: "d_ny_strip_asparagus_keto", name: "NY Strip & Buttered Asparagus", slot: "dinner", archetypes: ["keto"], keywords: ["steak", "beef", "ny strip", "asparagus", "keto"],
    build: (p, c, f) => {
      const asparagusG = Math.round(Math.min(200, Math.max(80, (c * 0.9) / D.asparagus_raw.carbs)));
      const steakG = Math.round(pos(p - asparagusG * D.asparagus_raw.protein) / D.ny_strip.protein);
      const butterG = Math.min(25, pos(f - steakG * D.ny_strip.fat));
      return [
        { text: `<strong>Preparation:</strong> Sear the NY strip to your liking and let it rest. Roast the asparagus${butterG > 2 ? " and finish with butter" : ""}.` },
        { name: "New York Strip Steak", category: "proteins", qty: steakG, unit: "g", text: `<strong>NY Strip (Raw):</strong> ${steakG}g ${toOz(steakG)}` },
        { name: "Asparagus", category: "produce", qty: asparagusG, unit: "g", text: `<strong>Asparagus:</strong> ${asparagusG}g` },
        { name: "Grass-Fed Butter", category: "fats", qty: butterG, unit: "g", text: butterG > 2 ? `<strong>Butter:</strong> ${tsp(butterG)}` : `` },
      ];
    },
  },

  // --- KETO SNACK ---
  {
    id: "s_string_cheese_walnuts_keto", name: "String Cheese & Walnuts", slot: "snack", archetypes: ["keto"], keywords: ["cheese", "walnuts", "keto"],
    build: (p, c, f) => {
      const stick = UNIT_WEIGHT_G.pieces;
      const cheese = Math.min(5, Math.max(1, Math.round((p * 0.8) / (stick * D.string_cheese.protein))));
      const walnutG = Math.round(pos(f - cheese * stick * D.string_cheese.fat) / D.walnuts_raw.fat);
      const whitesG = Math.round(pos(p - cheese * stick * D.string_cheese.protein - walnutG * D.walnuts_raw.protein) / D.egg_whites_liquid.protein);
      return [
        { text: `<strong>Preparation:</strong> Ready-to-eat snack.${after("Pair string cheese with", [walnutG > 2 && "walnuts", whitesG > 10 && "hard-boiled egg whites"])}` },
        { name: "String Cheese", category: "dairy", qty: cheese, unit: "pieces", text: `<strong>String Cheese:</strong> ${cheese} stick(s)` },
        { name: "Raw Walnuts", category: "fats", qty: walnutG, unit: "g", text: walnutG > 2 ? `<strong>Walnuts:</strong> ${walnutG}g` : `` },
        { name: "Liquid Egg Whites", category: "proteins", qty: whitesG, unit: "g", text: whitesG > 10 ? `<strong>Hard-Boiled Egg Whites:</strong> ${whitesG}g` : `` },
      ];
    },
  },
  {
    id: "s_tuna_stuffed_avocado_keto", name: "Tuna-Stuffed Avocado", slot: "snack", archetypes: ["keto"], keywords: ["tuna", "avocado", "fish", "keto"],
    build: (p, c, f) => {
      const tunaG = Math.round(p / D.tuna_canned.protein);
      const avoG = Math.round(Math.min(pos(c) / D.avocado_hass.carbs, pos(f - tunaG * D.tuna_canned.fat) / D.avocado_hass.fat));
      const oilG = Math.min(25, pos(f - tunaG * D.tuna_canned.fat - avoG * D.avocado_hass.fat));
      return [
        { text: `<strong>Preparation:</strong> Mix the drained tuna${oilG > 2 ? " with olive oil" : ""} and spoon it into a halved avocado.${TUNA_LABEL_NOTE}` },
        { name: "Canned Tuna", category: "proteins", qty: tunaG, unit: "g", text: `<strong>Canned Tuna (Drained):</strong> ${tunaG}g` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },

  // --- EVERYDAY: two carb sources for the biggest targets ---
  {
    id: "l_chicken_rice_sweet_potato_power_plate", name: "Chicken, Rice & Sweet Potato Power Plate", slot: "lunch", archetypes: ["omnivore"], keywords: ["chicken", "rice", "sweet potato"],
    build: (p, c, f) => {
      const broccoliG = 100;
      const riceG = Math.round((c * 0.55) / D.jasmine_rice_dry.carbs);
      const potatoG = Math.round(pos(c - riceG * D.jasmine_rice_dry.carbs - broccoliG * D.broccoli_raw.carbs) / D.sweet_potato_raw.carbs);
      const chickenG = Math.round(pos(p - riceG * D.jasmine_rice_dry.protein - potatoG * D.sweet_potato_raw.protein - broccoliG * D.broccoli_raw.protein) / D.chicken_breast.protein);
      const oilG = pos(f - chickenG * D.chicken_breast.fat - riceG * D.jasmine_rice_dry.fat);
      return [
        { text: `<strong>Preparation:</strong> Cook the jasmine rice and roast cubed sweet potato with the broccoli${oilG > 2 ? " in olive oil" : ""}. Grill the chicken breast and slice it over the plate.` },
        { name: "Chicken Breast", category: "proteins", qty: chickenG, unit: "g", text: `<strong>Chicken Breast (Raw):</strong> ${chickenG}g ${toOz(chickenG)}` },
        { name: "Jasmine White Rice", category: "starches", qty: riceG, unit: "g", text: `<strong>Jasmine Rice (Dry):</strong> ${riceG}g` },
        { name: "Sweet Potato", category: "starches", qty: potatoG, unit: "g", text: `<strong>Sweet Potato (Raw):</strong> ${potatoG}g` },
        { name: "Broccoli Florets", category: "produce", qty: broccoliG, unit: "g", text: `<strong>Broccoli Florets:</strong> ${broccoliG}g` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },
  {
    id: "b_chicken_sweet_potato_apple_hash", name: "Chicken, Sweet Potato & Apple Breakfast Hash", slot: "breakfast", archetypes: ["omnivore", "paleo"], keywords: ["chicken", "sweet potato", "apple", "hash"],
    build: (p, c, f) => {
      const potatoG = Math.round((c * 0.6) / D.sweet_potato_raw.carbs);
      const appleG = Math.round(pos(c - potatoG * D.sweet_potato_raw.carbs) / D.apple_raw.carbs);
      const chickenG = Math.round(pos(p - potatoG * D.sweet_potato_raw.protein - appleG * D.apple_raw.protein) / D.chicken_breast.protein);
      const oilG = pos(f - chickenG * D.chicken_breast.fat);
      return [
        { text: `<strong>Preparation:</strong> Dice the chicken breast, sweet potato, and apple, and cook them in a skillet${oilG > 2 ? " with olive oil" : ""} until the potato is tender.` },
        { name: "Chicken Breast", category: "proteins", qty: chickenG, unit: "g", text: `<strong>Chicken Breast (Raw):</strong> ${chickenG}g ${toOz(chickenG)}` },
        { name: "Sweet Potato", category: "starches", qty: potatoG, unit: "g", text: `<strong>Sweet Potato (Raw):</strong> ${potatoG}g` },
        { name: "Raw Apple", category: "produce", qty: appleG, unit: "g", text: `<strong>Apple:</strong> ${appleG}g` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },
  {
    id: "d_pork_tenderloin_sweet_potato_pineapple", name: "Pork Tenderloin, Sweet Potato & Pineapple", slot: "dinner", archetypes: ["omnivore", "paleo"], keywords: ["pork", "sweet potato", "pineapple"],
    build: (p, c, f) => {
      const greenBeansG = 100;
      const potatoG = Math.round((c * 0.6) / D.sweet_potato_raw.carbs);
      const pineappleG = Math.round(pos(c - potatoG * D.sweet_potato_raw.carbs - greenBeansG * D.green_beans_raw.carbs) / D.pineapple_raw.carbs);
      const porkG = Math.round(pos(p - potatoG * D.sweet_potato_raw.protein - greenBeansG * D.green_beans_raw.protein - pineappleG * D.pineapple_raw.protein) / D.pork_tenderloin.protein);
      const oilG = pos(f - porkG * D.pork_tenderloin.fat);
      return [
        { text: `<strong>Preparation:</strong> Roast the pork tenderloin with cubed sweet potato and the green beans${oilG > 2 ? " in olive oil" : ""}. Slice and serve with fresh pineapple.` },
        { name: "Pork Tenderloin", category: "proteins", qty: porkG, unit: "g", text: `<strong>Pork Tenderloin (Raw):</strong> ${porkG}g ${toOz(porkG)}` },
        { name: "Sweet Potato", category: "starches", qty: potatoG, unit: "g", text: `<strong>Sweet Potato (Raw):</strong> ${potatoG}g` },
        { name: "Pineapple", category: "produce", qty: pineappleG, unit: "g", text: `<strong>Pineapple:</strong> ${pineappleG}g` },
        { name: "Green Beans", category: "produce", qty: greenBeansG, unit: "g", text: `<strong>Green Beans:</strong> ${greenBeansG}g` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },
  {
    id: "s_rice_cakes_banana_whey", name: "Rice Cakes, Banana & Whey Shake", slot: "snack", archetypes: ["omnivore", "vegetarian"], keywords: ["rice cakes", "banana", "whey", "shake"],
    build: (p, c, f) => {
      const cakes = Math.min(6, Math.max(1, Math.round((c * 0.55) / D.rice_cake.carbs)));
      const bananaG = Math.round(pos(c - cakes * D.rice_cake.carbs) / D.banana_raw.carbs);
      const pbG = Math.round(pos(f - cakes * D.rice_cake.fat - bananaG * D.banana_raw.fat) / D.peanut_butter_nat.fat);
      const wheyG = Math.round(pos(p - cakes * D.rice_cake.protein - bananaG * D.banana_raw.protein - pbG * D.peanut_butter_nat.protein) / D.whey_isolate.protein);
      return [
        { text: `<strong>Preparation:</strong> Top the rice cakes with sliced banana${pbG > 2 ? " and peanut butter" : ""}.${wheyG > 5 ? " Drink the whey shake on the side." : ""}` },
        { name: "Rice Cakes", category: "starches", qty: cakes, unit: "cakes", text: `<strong>Plain Rice Cakes:</strong> ${riceCakes(cakes)}` },
        { name: "Banana", category: "produce", qty: bananaG, unit: "g", text: `<strong>Banana:</strong> ${bananaG}g` },
        { name: "Natural Peanut Butter", category: "fats", qty: pbG, unit: "g", text: pbG > 2 ? `<strong>Peanut Butter:</strong> ${pbG}g` : `` },
        { name: "Whey Protein Isolate", category: "proteins", qty: wheyG, unit: "g", text: wheyG > 5 ? `<strong>Whey Isolate (Shake):</strong> ${wheyG}g` : `` },
      ];
    },
  },
  {
    id: "s_banana_protein_oat_cup", name: "Banana Protein Oat Cup", slot: "snack", archetypes: ["omnivore", "vegetarian"], keywords: ["oats", "banana", "whey", "milk"],
    build: (p, c, f) => {
      const milkG = 150;
      const bananaG = Math.round((c * 0.4) / D.banana_raw.carbs);
      const oatsG = Math.round(pos(c - milkG * D.milk_skim.carbs - bananaG * D.banana_raw.carbs) / D.rolled_oats_dry.carbs);
      const pbG = Math.round(pos(f - oatsG * D.rolled_oats_dry.fat) / D.peanut_butter_nat.fat);
      const wheyG = Math.round(pos(p - milkG * D.milk_skim.protein - oatsG * D.rolled_oats_dry.protein - pbG * D.peanut_butter_nat.protein - bananaG * D.banana_raw.protein) / D.whey_isolate.protein);
      return [
        { text: `<strong>Preparation:</strong> Stir ${andList(["the rolled oats", wheyG > 5 && "whey"])} into the skim milk and chill.${after("Top with", [bananaG > 10 && "sliced banana", pbG > 2 && "peanut butter"])}` },
        { name: "Skim Milk", category: "dairy", qty: milkG, unit: "g", text: `<strong>Skim Milk:</strong> ${milkG}g` },
        { name: "Rolled Oats (Dry)", category: "starches", qty: oatsG, unit: "g", text: `<strong>Rolled Oats (Dry):</strong> ${oatsG}g` },
        { name: "Whey Protein Isolate", category: "proteins", qty: wheyG, unit: "g", text: wheyG > 5 ? `<strong>Whey Isolate:</strong> ${wheyG}g` : `` },
        { name: "Banana", category: "produce", qty: bananaG, unit: "g", text: bananaG > 10 ? `<strong>Banana:</strong> ${bananaG}g` : `` },
        { name: "Natural Peanut Butter", category: "fats", qty: pbG, unit: "g", text: pbG > 2 ? `<strong>Peanut Butter:</strong> ${pbG}g` : `` },
      ];
    },
  },
  {
    id: "s_turkey_sourdough_grapes", name: "Turkey on Sourdough & Grapes", slot: "snack", archetypes: ["omnivore"], keywords: ["turkey", "sourdough", "sandwich", "grapes"],
    build: (p, c, f) => {
      const slices = Math.min(2, Math.max(1, Math.round((c * 0.6) / D.sourdough_slice.carbs)));
      const grapeG = Math.round(pos(c - slices * D.sourdough_slice.carbs) / D.grapes_raw.carbs);
      const turkeyG = Math.round(pos(p - slices * D.sourdough_slice.protein - grapeG * D.grapes_raw.protein) / D.turkey_breast.protein);
      const avoG = Math.round(pos(f - slices * D.sourdough_slice.fat - turkeyG * D.turkey_breast.fat) / D.avocado_hass.fat);
      return [
        { text: `<strong>Preparation:</strong> Roast the turkey breast and layer it, sliced,${avoG > 5 ? " with mashed avocado" : ""} on the sourdough.${grapeG > 10 ? " Serve with grapes." : ""}` },
        { name: "Sourdough Bread", category: "starches", qty: slices, unit: "slices", text: `<strong>Sourdough Bread:</strong> ${slices} slice(s)` },
        { name: "Turkey Breast", category: "proteins", qty: turkeyG, unit: "g", text: `<strong>Turkey Breast (Raw):</strong> ${turkeyG}g ${toOz(turkeyG)}` },
        { name: "Grapes", category: "produce", qty: grapeG, unit: "g", text: grapeG > 10 ? `<strong>Grapes:</strong> ${grapeG}g` : `` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
      ];
    },
  },
  {
    id: "s_mango_oat_smoothie_vegan", name: "Mango Oat Protein Smoothie", slot: "snack", archetypes: ["vegan", "vegetarian"], keywords: ["smoothie", "mango", "oats", "vegan"],
    build: (p, c, f) => {
      const milkG = 250;
      const mangoG = Math.round((c * 0.6) / D.mango_raw.carbs);
      const oatsG = Math.round(pos(c - milkG * D.milk_almond_unsweet.carbs - mangoG * D.mango_raw.carbs) / D.rolled_oats_dry.carbs);
      const chiaG = Math.min(25, Math.round(pos(f - milkG * D.milk_almond_unsweet.fat - oatsG * D.rolled_oats_dry.fat - 0.03 * p) / D.chia_seeds.fat));
      const powderG = Math.round(pos(p - milkG * D.milk_almond_unsweet.protein - oatsG * D.rolled_oats_dry.protein - chiaG * D.chia_seeds.protein - mangoG * D.mango_raw.protein) / D.plant_protein.protein);
      return [
        { text: `<strong>Preparation:</strong> Blend ${andList(["the mango", oatsG > 5 && "rolled oats", powderG > 5 && "plant protein", chiaG > 2 && "chia seeds"])} with cold almond milk.` },
        { name: "Unsweetened Almond Milk", category: "dairy", qty: milkG, unit: "g", text: `<strong>Unsweetened Almond Milk:</strong> ${milkG}g` },
        { name: "Mangoes", category: "produce", qty: mangoG, unit: "g", text: `<strong>Mango:</strong> ${mangoG}g` },
        { name: "Rolled Oats (Dry)", category: "starches", qty: oatsG, unit: "g", text: oatsG > 5 ? `<strong>Rolled Oats (Dry):</strong> ${oatsG}g` : `` },
        { name: "Plant Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG > 5 ? `<strong>Plant Protein:</strong> ${powderG}g` : `` },
        { name: "Chia Seeds", category: "fats", qty: chiaG, unit: "g", text: chiaG > 2 ? `<strong>Chia Seeds:</strong> ${chiaG}g` : `` },
      ];
    },
  },
  {
    id: "s_rice_cakes_pb_banana_vegan", name: "Rice Cakes, Peanut Butter & Banana", slot: "snack", archetypes: ["vegan", "vegetarian"], keywords: ["rice cakes", "peanut butter", "banana", "vegan"],
    build: (p, c, f) => {
      const cakes = Math.min(6, Math.max(1, Math.round((c * 0.55) / D.rice_cake.carbs)));
      const bananaG = Math.round(pos(c - cakes * D.rice_cake.carbs) / D.banana_raw.carbs);
      const pbG = Math.round(pos(f - cakes * D.rice_cake.fat) / D.peanut_butter_nat.fat);
      const powderG = Math.round(pos(p - cakes * D.rice_cake.protein - bananaG * D.banana_raw.protein - pbG * D.peanut_butter_nat.protein) / D.pea_protein.protein);
      return [
        { text: `<strong>Preparation:</strong> ${pbG > 2 ? "Spread peanut butter on the rice cakes and top with" : "Top the rice cakes with"} sliced banana.${powderG >= SHAKE_MIN_G ? " Drink the pea protein on the side." : ""}` },
        { name: "Rice Cakes", category: "starches", qty: cakes, unit: "cakes", text: `<strong>Plain Rice Cakes:</strong> ${riceCakes(cakes)}` },
        { name: "Natural Peanut Butter", category: "fats", qty: pbG, unit: "g", text: pbG > 2 ? `<strong>Peanut Butter:</strong> ${pbG}g` : `` },
        { name: "Banana", category: "produce", qty: bananaG, unit: "g", text: `<strong>Banana:</strong> ${bananaG}g` },
        { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG >= SHAKE_MIN_G ? `<strong>Pea Protein Isolate (Side Shake):</strong> ${powderG}g` : `` },
      ];
    },
  },
  // --- ALLERGY-SAFE SNACKS (meal re-audit, Dec 1, N2) ---
  // With every portion held to one sitting (portions.ts), a client with several allergies had no library snack at all: the old melon-and-jerky
  // snacks no longer land, and the added ones are mostly dairy, oats or rice cakes with peanut butter. A gluten, dairy and egg client (B12) had
  // no snack any day, and a tree nut, dairy and gluten client's allergy rebuild (B11) left the snack empty all week. These five have NO gluten,
  // dairy, egg, peanut, tree nut or soy, each with a different main protein, and every food is a row of the USDA food table. Jerky is left
  // out on purpose: most jerky is marinated in soy sauce, often made with wheat, which a food-name check cannot see.
  {
    id: "s_turkey_rice_cakes_apple", name: "Turkey Rice Cakes, Apple & Pumpkin Seeds", slot: "snack", archetypes: ["omnivore"], keywords: ["turkey", "rice cakes", "apple", "pumpkin seeds"],
    build: (p, c, f) => {
      const cakes = Math.min(4, Math.max(1, Math.round((c * 0.45) / D.rice_cake.carbs)));
      const turkeyFirst = (p * 0.85) / D.turkey_breast.protein;
      const seedG = Math.min(30, Math.round(pos(f - cakes * D.rice_cake.fat - turkeyFirst * D.turkey_breast.fat) / D.pumpkin_seeds.fat));
      const appleG = Math.round(pos(c - cakes * D.rice_cake.carbs - seedG * D.pumpkin_seeds.carbs) / D.apple_raw.carbs);
      const turkeyG = Math.round(pos(p - cakes * D.rice_cake.protein - seedG * D.pumpkin_seeds.protein - appleG * D.apple_raw.protein) / D.turkey_breast.protein);
      return [
        { text: `<strong>Preparation:</strong> Roast the turkey breast, slice it, and layer it on the rice cakes.${after("Serve with", [appleG > 10 && "apple slices", seedG > 2 && "pumpkin seeds"])}` },
        { name: "Turkey Breast", category: "proteins", qty: turkeyG, unit: "g", text: `<strong>Turkey Breast (Raw):</strong> ${turkeyG}g ${toOz(turkeyG)}` },
        { name: "Rice Cakes", category: "starches", qty: cakes, unit: "cakes", text: `<strong>Plain Rice Cakes:</strong> ${riceCakes(cakes)}` },
        { name: "Raw Apple", category: "produce", qty: appleG, unit: "g", text: appleG > 10 ? `<strong>Apple:</strong> ${appleG}g` : `` },
        { name: "Pumpkin Seeds", category: "fats", qty: seedG, unit: "g", text: seedG > 2 ? `<strong>Pumpkin Seeds:</strong> ${seedG}g` : `` },
      ];
    },
  },
  {
    id: "s_tuna_rice_cakes_pineapple", name: "Tuna & Avocado Rice Cakes with Pineapple", slot: "snack", archetypes: ["omnivore", "pescatarian"], keywords: ["tuna", "rice cakes", "avocado", "pineapple", "fish"],
    build: (p, c, f) => {
      const cakes = Math.min(4, Math.max(1, Math.round((c * 0.45) / D.rice_cake.carbs)));
      const tunaFirst = (p * 0.9) / D.tuna_canned.protein;
      const avoG = Math.round(pos(f - cakes * D.rice_cake.fat - tunaFirst * D.tuna_canned.fat) / D.avocado_hass.fat);
      const pineappleG = Math.round(pos(c - cakes * D.rice_cake.carbs - avoG * D.avocado_hass.carbs) / D.pineapple_raw.carbs);
      const tunaG = Math.round(pos(p - cakes * D.rice_cake.protein - avoG * D.avocado_hass.protein - pineappleG * D.pineapple_raw.protein) / D.tuna_canned.protein);
      return [
        { text: `<strong>Preparation:</strong> Mix the canned tuna with a squeeze of lemon juice${avoG > 5 ? " and the mashed avocado" : ""}, and spoon it onto the rice cakes.${pineappleG > 10 ? " Serve with pineapple." : ""}${TUNA_LABEL_NOTE}` },
        { name: "Canned Tuna", category: "proteins", qty: tunaG, unit: "g", text: `<strong>Canned Tuna (Drained):</strong> ${tunaG}g` },
        { name: "Lemon Juice", category: "produce", qty: 5, unit: "g", text: `<strong>Lemon Juice:</strong> 1.0 tsp` },
        { name: "Rice Cakes", category: "starches", qty: cakes, unit: "cakes", text: `<strong>Plain Rice Cakes:</strong> ${riceCakes(cakes)}` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
        { name: "Pineapple", category: "produce", qty: pineappleG, unit: "g", text: pineappleG > 10 ? `<strong>Pineapple:</strong> ${pineappleG}g` : `` },
      ];
    },
  },
  {
    id: "s_chicken_roasted_chickpeas_grapes", name: "Chicken & Crispy Roasted Chickpeas with Grapes", slot: "snack", archetypes: ["omnivore"], keywords: ["chicken", "chickpeas", "roasted chickpeas", "grapes"],
    build: (p, c, f) => {
      const chickpeaG = Math.round((c * 0.55) / D.chickpeas_cooked.carbs);
      const grapeG = Math.round(pos(c - chickpeaG * D.chickpeas_cooked.carbs) / D.grapes_raw.carbs);
      const chickenG = Math.round(pos(p - chickpeaG * D.chickpeas_cooked.protein - grapeG * D.grapes_raw.protein) / D.chicken_breast.protein);
      const oilG = Math.round(pos(f - chickpeaG * D.chickpeas_cooked.fat - chickenG * D.chicken_breast.fat - grapeG * D.grapes_raw.fat));
      return [
        { text: `<strong>Preparation:</strong> Toss the chickpeas${oilG > 2 ? " in olive oil" : ""} with paprika and salt and roast at 400°F until crisp. Bake the chicken breast and slice it.${grapeG > 10 ? " Serve with grapes." : ""}` },
        { name: "Chicken Breast", category: "proteins", qty: chickenG, unit: "g", text: `<strong>Chicken Breast (Raw):</strong> ${chickenG}g ${toOz(chickenG)}` },
        { name: "Chickpeas (Cooked)", category: "starches", qty: chickpeaG, unit: "g", text: `<strong>Chickpeas (Cooked):</strong> ${chickpeaG}g` },
        { name: "Grapes", category: "produce", qty: grapeG, unit: "g", text: grapeG > 10 ? `<strong>Grapes:</strong> ${grapeG}g` : `` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },
  {
    id: "s_shrimp_mango_avocado", name: "Shrimp, Mango & Avocado Cup", slot: "snack", archetypes: ["omnivore", "pescatarian", "paleo"], keywords: ["shrimp", "mango", "avocado", "seafood"],
    build: (p, c, f) => {
      const shrimpFirst = (p * 0.9) / D.shrimp_raw.protein;
      const avoG = Math.round(pos(f - shrimpFirst * D.shrimp_raw.fat) / D.avocado_hass.fat);
      const mangoG = Math.round(pos(c - avoG * D.avocado_hass.carbs) / D.mango_raw.carbs);
      const shrimpG = Math.round(pos(p - avoG * D.avocado_hass.protein - mangoG * D.mango_raw.protein) / D.shrimp_raw.protein);
      return [
        { text: `<strong>Preparation:</strong> Poach the shrimp, chill, and toss with diced mango${avoG > 5 ? " and avocado" : ""} and a squeeze of lime juice.` },
        { name: "Raw Shrimp", category: "proteins", qty: shrimpG, unit: "g", text: `<strong>Shrimp (Raw):</strong> ${shrimpG}g ${toOz(shrimpG)}` },
        { name: "Lime Juice", category: "produce", qty: 5, unit: "g", text: `<strong>Lime Juice:</strong> 1.0 tsp` },
        { name: "Mangoes", category: "produce", qty: mangoG, unit: "g", text: `<strong>Mango:</strong> ${mangoG}g` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
      ];
    },
  },
  {
    id: "s_berry_banana_pea_protein_seeds", name: "Berry Banana Pea Protein Shake & Pumpkin Seeds", slot: "snack", archetypes: ["omnivore", "vegan", "vegetarian"], keywords: ["smoothie", "shake", "berries", "banana", "pea protein", "pumpkin seeds"],
    build: (p, c, f) => {
      const bananaG = Math.round((c * 0.5) / D.banana_raw.carbs);
      const seedG = Math.min(30, Math.round(pos(f - 0.02 * p) / D.pumpkin_seeds.fat));
      const berryG = Math.round(pos(c - bananaG * D.banana_raw.carbs - seedG * D.pumpkin_seeds.carbs) / D.berries_mixed.carbs);
      const powderG = Math.round(pos(p - seedG * D.pumpkin_seeds.protein - bananaG * D.banana_raw.protein - berryG * D.berries_mixed.protein) / D.pea_protein.protein);
      return [
        { text: `<strong>Preparation:</strong> Blend ${andList(["the banana", berryG > 10 && "mixed berries", powderG > 5 && "pea protein"])} with cold water and ice.${seedG > 2 ? " Eat the pumpkin seeds on the side." : ""}` },
        { name: "Banana", category: "produce", qty: bananaG, unit: "g", text: `<strong>Banana:</strong> ${bananaG}g` },
        { name: "Mixed Berries", category: "produce", qty: berryG, unit: "g", text: berryG > 10 ? `<strong>Mixed Berries:</strong> ${berryG}g` : `` },
        { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG > 5 ? `<strong>Pea Protein Isolate:</strong> ${powderG}g` : `` },
        { name: "Pumpkin Seeds", category: "fats", qty: seedG, unit: "g", text: seedG > 2 ? `<strong>Pumpkin Seeds:</strong> ${seedG}g` : `` },
      ];
    },
  },
  // --- CELIAC-SAFE BREAKFASTS (meal re-audit, Dec 1) ---
  // Once oats count as gluten for a celiac or gluten rule (oats are nearly always cross-contacted), every vegan breakfast that was gluten-free was
  // oat-based, so a celiac vegan had no breakfast at all; a celiac pescatarian had none even before. Three vegan breakfasts with no gluten, oats,
  // dairy, egg, peanut or tree nut (one with soy, two without), and a pescatarian one with no gluten or oats. Every food is a USDA food-table row.
  {
    id: "b_tofu_scramble_sweet_potato_vegan", name: "Tofu Scramble with Sweet Potato Hash", slot: "breakfast", archetypes: ["vegan", "vegetarian"], keywords: ["tofu", "sweet potato", "scramble", "vegan"],
    build: (p, c, f) => {
      const pepperG = 60;
      const spinachG = 30;
      const tofuG = Math.round(Math.min((p * 0.85) / D.tofu_extra_firm.protein, (f * 0.85) / D.tofu_extra_firm.fat));
      const oilG = Math.round(pos(f - tofuG * D.tofu_extra_firm.fat - pepperG * D.bell_pepper_raw.fat - spinachG * D.spinach_raw.fat));
      const sidesC = pepperG * D.bell_pepper_raw.carbs + spinachG * D.spinach_raw.carbs + tofuG * D.tofu_extra_firm.carbs;
      const potatoG = Math.round(Math.min(300, pos(c - sidesC) / D.sweet_potato_raw.carbs));
      const berryG = Math.round(pos(c - sidesC - potatoG * D.sweet_potato_raw.carbs) / D.berries_mixed.carbs);
      const powderG = Math.round(
        pos(p - tofuG * D.tofu_extra_firm.protein - potatoG * D.sweet_potato_raw.protein - pepperG * D.bell_pepper_raw.protein - spinachG * D.spinach_raw.protein - berryG * D.berries_mixed.protein) / D.pea_protein.protein
      );
      return [
        { text: `<strong>Preparation:</strong> Crumble the tofu and pan-sear it${oilG > 2 ? " in olive oil" : ""} with the diced bell pepper and spinach. Roast the diced sweet potato until crisp.${berryG > 10 ? " Serve with mixed berries." : ""}${powderG >= SHAKE_MIN_G ? " Drink the pea protein on the side." : ""}` },
        { name: "Extra Firm Tofu", category: "proteins", qty: tofuG, unit: "g", text: `<strong>Extra Firm Tofu:</strong> ${tofuG}g ${toOz(tofuG)}` },
        { name: "Sweet Potato", category: "starches", qty: potatoG, unit: "g", text: `<strong>Sweet Potato (Raw):</strong> ${potatoG}g` },
        { name: "Bell Pepper", category: "produce", qty: pepperG, unit: "g", text: `<strong>Bell Pepper (Diced):</strong> ${pepperG}g` },
        { name: "Fresh Spinach", category: "produce", qty: spinachG, unit: "g", text: `<strong>Fresh Spinach:</strong> ${spinachG}g` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
        { name: "Mixed Berries", category: "produce", qty: berryG, unit: "g", text: berryG > 10 ? `<strong>Mixed Berries:</strong> ${berryG}g` : `` },
        { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG >= SHAKE_MIN_G ? `<strong>Pea Protein Isolate (Side Shake):</strong> ${powderG}g` : `` },
      ];
    },
  },
  {
    id: "b_mango_chia_pudding_vegan", name: "Mango Chia Pudding with Pea Protein", slot: "breakfast", archetypes: ["vegan", "vegetarian"], keywords: ["chia", "pudding", "mango", "soy milk", "vegan"],
    build: (p, c, f) => {
      const milkG = 250;
      const chiaG = Math.min(25, Math.max(10, Math.round((pos(f - milkG * D.milk_soy_unsweet.fat) * 0.8) / D.chia_seeds.fat)));
      const mangoG = Math.round((c * 0.5) / D.mango_raw.carbs);
      const bananaG = Math.round(pos(c - milkG * D.milk_soy_unsweet.carbs - chiaG * D.chia_seeds.carbs - mangoG * D.mango_raw.carbs) / D.banana_raw.carbs);
      const seedG = Math.round(pos(f - milkG * D.milk_soy_unsweet.fat - chiaG * D.chia_seeds.fat - 0.02 * p) / D.pumpkin_seeds.fat);
      const powderG = Math.round(
        pos(p - milkG * D.milk_soy_unsweet.protein - chiaG * D.chia_seeds.protein - mangoG * D.mango_raw.protein - bananaG * D.banana_raw.protein - seedG * D.pumpkin_seeds.protein) / D.pea_protein.protein
      );
      return [
        { text: `<strong>Preparation:</strong> Stir ${andList(["the chia seeds", powderG > 5 && "pea protein"])} into the soy milk and refrigerate overnight.${after("Top with", [mangoG > 10 && "diced mango", bananaG > 10 && "sliced banana", seedG > 2 && "pumpkin seeds"])}` },
        { name: "Unsweetened Soy Milk", category: "dairy", qty: milkG, unit: "g", text: `<strong>Unsweetened Soy Milk:</strong> ${milkG}g` },
        { name: "Chia Seeds", category: "fats", qty: chiaG, unit: "g", text: `<strong>Chia Seeds:</strong> ${chiaG}g` },
        { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG > 5 ? `<strong>Pea Protein Isolate:</strong> ${powderG}g` : `` },
        { name: "Mangoes", category: "produce", qty: mangoG, unit: "g", text: `<strong>Mango:</strong> ${mangoG}g` },
        { name: "Banana", category: "produce", qty: bananaG, unit: "g", text: bananaG > 10 ? `<strong>Banana:</strong> ${bananaG}g` : `` },
        { name: "Pumpkin Seeds", category: "fats", qty: seedG, unit: "g", text: seedG > 2 ? `<strong>Pumpkin Seeds:</strong> ${seedG}g` : `` },
      ];
    },
  },
  {
    id: "b_quinoa_berry_bowl_vegan", name: "Warm Quinoa Breakfast Bowl with Berries", slot: "breakfast", archetypes: ["vegan", "vegetarian"], keywords: ["quinoa", "berries", "banana", "pumpkin seeds", "vegan"],
    build: (p, c, f) => {
      const quinoaG = Math.round((c * 0.55) / D.quinoa_dry.carbs);
      const berryG = Math.round((c * 0.2) / D.berries_mixed.carbs);
      const seedG = Math.round(pos(f - quinoaG * D.quinoa_dry.fat) / D.pumpkin_seeds.fat);
      const bananaG = Math.round(pos(c - quinoaG * D.quinoa_dry.carbs - berryG * D.berries_mixed.carbs - seedG * D.pumpkin_seeds.carbs) / D.banana_raw.carbs);
      const powderG = Math.round(
        pos(p - quinoaG * D.quinoa_dry.protein - berryG * D.berries_mixed.protein - seedG * D.pumpkin_seeds.protein - bananaG * D.banana_raw.protein) / D.pea_protein.protein
      );
      return [
        { text: `<strong>Preparation:</strong> Simmer the quinoa until tender${powderG > 5 ? " and stir in the pea protein" : ""}.${after("Top with", [berryG > 10 && "mixed berries", bananaG > 10 && "sliced banana", seedG > 2 && "pumpkin seeds"])}${QUINOA_LABEL_NOTE}` },
        { name: "Dry Quinoa", category: "starches", qty: quinoaG, unit: "g", text: `<strong>Quinoa (Dry):</strong> ${quinoaG}g` },
        { name: "Mixed Berries", category: "produce", qty: berryG, unit: "g", text: berryG > 10 ? `<strong>Mixed Berries:</strong> ${berryG}g` : `` },
        { name: "Banana", category: "produce", qty: bananaG, unit: "g", text: bananaG > 10 ? `<strong>Banana:</strong> ${bananaG}g` : `` },
        { name: "Pumpkin Seeds", category: "fats", qty: seedG, unit: "g", text: seedG > 2 ? `<strong>Pumpkin Seeds:</strong> ${seedG}g` : `` },
        { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG > 5 ? `<strong>Pea Protein Isolate:</strong> ${powderG}g` : `` },
      ];
    },
  },
  {
    id: "b_salmon_egg_potato_hash", name: "Salmon & Egg Breakfast Hash with Berries", slot: "breakfast", archetypes: ["pescatarian", "omnivore", "paleo"], keywords: ["salmon", "eggs", "potatoes", "hash", "berries", "fish"],
    build: (p, c, f) => {
      const spinachG = 40;
      const eggs = Math.min(3, Math.max(1, Math.round((f * 0.35) / D.egg_whole_large.fat)));
      const salmonG = Math.max(60, Math.round(Math.min((p * 0.45) / D.salmon_raw.protein, pos(f - eggs * D.egg_whole_large.fat) / D.salmon_raw.fat)));
      const oilG = Math.round(pos(f - eggs * D.egg_whole_large.fat - salmonG * D.salmon_raw.fat - spinachG * D.spinach_raw.fat));
      const potatoG = Math.round(Math.min(300, (c * 0.7) / D.potato_russet_raw.carbs));
      const berryG = Math.round(pos(c - potatoG * D.potato_russet_raw.carbs - eggs * D.egg_whole_large.carbs - spinachG * D.spinach_raw.carbs) / D.berries_mixed.carbs);
      const whitesG = Math.round(
        pos(p - eggs * D.egg_whole_large.protein - salmonG * D.salmon_raw.protein - potatoG * D.potato_russet_raw.protein - spinachG * D.spinach_raw.protein - berryG * D.berries_mixed.protein) / D.egg_whites_liquid.protein
      );
      return [
        { text: `<strong>Preparation:</strong> Dice and pan-fry the potatoes${oilG > 2 ? " in olive oil" : ""} until crisp. Flake in the seared salmon and the spinach, then scramble the whole eggs${whitesG > 10 ? " with the egg whites" : ""} into the hash.${berryG > 10 ? " Serve with mixed berries." : ""}` },
        { name: "Atlantic Salmon", category: "proteins", qty: salmonG, unit: "g", text: `<strong>Atlantic Salmon (Raw):</strong> ${salmonG}g ${toOz(salmonG)}` },
        { name: "Whole Eggs", category: "proteins", qty: eggs, unit: "large", text: `<strong>Whole Eggs:</strong> ${eggs} large` },
        { name: "Liquid Egg Whites", category: "proteins", qty: whitesG, unit: "g", text: whitesG > 10 ? `<strong>Liquid Egg Whites:</strong> ${whitesG}g` : `` },
        { name: "Russet Potatoes", category: "starches", qty: potatoG, unit: "g", text: `<strong>Russet Potatoes (Raw):</strong> ${potatoG}g` },
        { name: "Fresh Spinach", category: "produce", qty: spinachG, unit: "g", text: `<strong>Fresh Spinach:</strong> ${spinachG}g` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
        { name: "Mixed Berries", category: "produce", qty: berryG, unit: "g", text: berryG > 10 ? `<strong>Mixed Berries:</strong> ${berryG}g` : `` },
      ];
    },
  },
  // --- CELIAC-SAFE DINNERS, BREAKFASTS AND A SNACK (code review, Dec 1) ---
  // A celiac vegan or vegetarian on a small, four-meal day had no dinner (every gluten-free vegan dinner needed more carbs or fat than a small
  // slot has), a celiac pescatarian had a single breakfast, and no low-fat pescatarian snack. No gluten, oats, peanut or tree nut in any.
  {
    id: "d_garlic_tofu_broccoli_vegan", name: "Garlic Tofu & Broccoli Stir-Fry", slot: "dinner", archetypes: ["vegan", "vegetarian", "pescatarian"], keywords: ["tofu", "broccoli", "edamame", "stir-fry", "vegan"],
    build: garlicTofuBroccoli,
  },
  {
    id: "d_tempeh_roasted_veg_vegan", name: "Tempeh & Roasted Vegetable Plate", slot: "dinner", archetypes: ["vegan", "vegetarian", "pescatarian"], keywords: ["tempeh", "zucchini", "peppers", "sweet potato", "vegan"],
    build: (p, c, f) => {
      const zucchiniG = 120;
      const pepperG = 100;
      const tempehG = Math.round(Math.min((p * 0.85) / D.tempeh_organic.protein, (f * 0.9) / D.tempeh_organic.fat));
      const vegC = zucchiniG * D.zucchini_raw.carbs + pepperG * D.bell_pepper_raw.carbs;
      const potatoG = Math.round(Math.min(300, pos(c - vegC - tempehG * D.tempeh_organic.carbs) / D.sweet_potato_raw.carbs));
      const edamameG = Math.round(pos(p - tempehG * D.tempeh_organic.protein - zucchiniG * D.zucchini_raw.protein - pepperG * D.bell_pepper_raw.protein - potatoG * D.sweet_potato_raw.protein) / D.edamame.protein);
      const oilG = Math.round(pos(f - tempehG * D.tempeh_organic.fat - edamameG * D.edamame.fat - zucchiniG * D.zucchini_raw.fat - pepperG * D.bell_pepper_raw.fat));
      return [
        { text: `<strong>Preparation:</strong> Roast the zucchini and bell pepper${potatoG > 10 ? " with the cubed sweet potato" : ""}${oilG > 2 ? " in olive oil" : ""} at 425°F. Pan-sear the sliced tempeh until golden.${edamameG > 10 ? " Serve with warm edamame." : ""}${TEMPEH_LABEL_NOTE}` },
        { name: "Organic Tempeh", category: "proteins", qty: tempehG, unit: "g", text: `<strong>Tempeh:</strong> ${tempehG}g ${toOz(tempehG)}` },
        { name: "Zucchini", category: "produce", qty: zucchiniG, unit: "g", text: `<strong>Zucchini:</strong> ${zucchiniG}g` },
        { name: "Bell Pepper", category: "produce", qty: pepperG, unit: "g", text: `<strong>Bell Pepper:</strong> ${pepperG}g` },
        { name: "Sweet Potato", category: "starches", qty: potatoG, unit: "g", text: potatoG > 10 ? `<strong>Sweet Potato (Raw):</strong> ${potatoG}g` : `` },
        { name: "Edamame", category: "proteins", qty: edamameG, unit: "g", text: edamameG > 10 ? `<strong>Edamame (Shelled):</strong> ${edamameG}g` : `` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
      ];
    },
  },
  {
    id: "d_lentil_tofu_spinach_skillet_vegan", name: "Lentil & Tofu Spinach Skillet", slot: "dinner", archetypes: ["vegan", "vegetarian", "pescatarian"], keywords: ["lentils", "tofu", "spinach", "vegan"],
    build: lentilTofuSpinach,
  },
  {
    id: "b_egg_scramble_potato_hash", name: "Egg & Egg White Scramble with Breakfast Potatoes", slot: "breakfast", archetypes: ["pescatarian", "omnivore", "paleo"], keywords: ["eggs", "egg whites", "potatoes", "hash", "spinach"],
    build: (p, c, f) => {
      const spinachG = 40;
      const pepperG = 60;
      const eggs = Math.min(3, Math.max(1, Math.round((f * 0.5) / D.egg_whole_large.fat)));
      const vegC = spinachG * D.spinach_raw.carbs + pepperG * D.bell_pepper_raw.carbs + eggs * D.egg_whole_large.carbs;
      const potatoG = Math.round(Math.min(300, pos(c * 0.8 - vegC) / D.potato_russet_raw.carbs));
      const berryG = Math.round(pos(c - vegC - potatoG * D.potato_russet_raw.carbs) / D.berries_mixed.carbs);
      const avoG = Math.round(pos(f - eggs * D.egg_whole_large.fat) / D.avocado_hass.fat);
      const whitesG = Math.round(
        pos(p - eggs * D.egg_whole_large.protein - potatoG * D.potato_russet_raw.protein - spinachG * D.spinach_raw.protein - pepperG * D.bell_pepper_raw.protein - berryG * D.berries_mixed.protein - avoG * D.avocado_hass.protein) / D.egg_whites_liquid.protein
      );
      return [
        { text: `<strong>Preparation:</strong> Roast the diced potatoes until crisp. Scramble the whole eggs${whitesG > 10 ? " with the egg whites" : ""}, bell pepper and spinach.${after("Serve with", [avoG > 5 && "sliced avocado", berryG > 10 && "mixed berries"])}` },
        { name: "Whole Eggs", category: "proteins", qty: eggs, unit: "large", text: `<strong>Whole Eggs:</strong> ${eggs} large` },
        { name: "Liquid Egg Whites", category: "proteins", qty: whitesG, unit: "g", text: whitesG > 10 ? `<strong>Liquid Egg Whites:</strong> ${whitesG}g` : `` },
        { name: "Russet Potatoes", category: "starches", qty: potatoG, unit: "g", text: `<strong>Russet Potatoes (Raw):</strong> ${potatoG}g` },
        { name: "Bell Pepper", category: "produce", qty: pepperG, unit: "g", text: `<strong>Bell Pepper (Diced):</strong> ${pepperG}g` },
        { name: "Fresh Spinach", category: "produce", qty: spinachG, unit: "g", text: `<strong>Fresh Spinach:</strong> ${spinachG}g` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
        { name: "Mixed Berries", category: "produce", qty: berryG, unit: "g", text: berryG > 10 ? `<strong>Mixed Berries:</strong> ${berryG}g` : `` },
      ];
    },
  },
  {
    id: "b_cream_of_rice_berries_eggs", name: "Cream of Rice with Berries & Scrambled Eggs", slot: "breakfast", archetypes: ["vegetarian", "pescatarian", "omnivore"], keywords: ["cream of rice", "berries", "banana", "eggs"],
    build: (p, c, f) => {
      const berryG = Math.round((c * 0.2) / D.berries_mixed.carbs);
      const eggs = Math.min(3, Math.max(1, Math.round((f * 0.8) / D.egg_whole_large.fat)));
      const riceG = Math.round(Math.min(120, pos(c * 0.65 - eggs * D.egg_whole_large.carbs) / D.cream_of_rice_dry.carbs));
      const bananaG = Math.round(pos(c - berryG * D.berries_mixed.carbs - riceG * D.cream_of_rice_dry.carbs - eggs * D.egg_whole_large.carbs) / D.banana_raw.carbs);
      const seedG = Math.round(pos(f - eggs * D.egg_whole_large.fat - riceG * D.cream_of_rice_dry.fat) / D.pumpkin_seeds.fat);
      const proteinLeft = pos(p - eggs * D.egg_whole_large.protein - riceG * D.cream_of_rice_dry.protein - berryG * D.berries_mixed.protein - bananaG * D.banana_raw.protein - seedG * D.pumpkin_seeds.protein);
      // Egg whites up to their one-sitting limit (250 g); a whey shake carries what a very big breakfast still needs.
      const whitesG = Math.round(Math.min(250, proteinLeft / D.egg_whites_liquid.protein));
      const wheyG = Math.round(pos(proteinLeft - whitesG * D.egg_whites_liquid.protein) / D.whey_isolate.protein);
      return [
        { text: `<strong>Preparation:</strong> Cook the cream of rice and top it with ${andList(["mixed berries", bananaG > 10 && "sliced banana", seedG > 2 && "pumpkin seeds"])}. Scramble the whole eggs${whitesG > 10 ? " with the egg whites" : ""} on the side.${wheyG >= SHAKE_MIN_G ? " Drink the whey on the side." : ""}` },
        { name: "Cream of Rice (Dry)", category: "starches", qty: riceG, unit: "g", text: `<strong>Cream of Rice (Dry):</strong> ${riceG}g` },
        { name: "Mixed Berries", category: "produce", qty: berryG, unit: "g", text: `<strong>Mixed Berries:</strong> ${berryG}g` },
        { name: "Banana", category: "produce", qty: bananaG, unit: "g", text: bananaG > 10 ? `<strong>Banana:</strong> ${bananaG}g` : `` },
        { name: "Whole Eggs", category: "proteins", qty: eggs, unit: "large", text: `<strong>Whole Eggs:</strong> ${eggs} large` },
        { name: "Liquid Egg Whites", category: "proteins", qty: whitesG, unit: "g", text: whitesG > 10 ? `<strong>Liquid Egg Whites:</strong> ${whitesG}g` : `` },
        { name: "Pumpkin Seeds", category: "fats", qty: seedG, unit: "g", text: seedG > 2 ? `<strong>Pumpkin Seeds:</strong> ${seedG}g` : `` },
        { name: "Whey Protein Isolate", category: "proteins", qty: wheyG, unit: "g", text: wheyG >= SHAKE_MIN_G ? `<strong>Whey Isolate (Side Shake):</strong> ${wheyG}g` : `` },
      ];
    },
  },
  {
    id: "s_shrimp_pineapple_rice_cakes", name: "Chilled Shrimp with Pineapple & Rice Cakes", slot: "snack", archetypes: ["omnivore", "pescatarian"], keywords: ["shrimp", "pineapple", "rice cakes", "seafood"],
    build: (p, c, f) => {
      const cakes = Math.min(4, Math.max(1, Math.round((c * 0.45) / D.rice_cake.carbs)));
      const pineappleG = Math.round(pos(c - cakes * D.rice_cake.carbs) / D.pineapple_raw.carbs);
      const shrimpG = Math.round(pos(p - cakes * D.rice_cake.protein - pineappleG * D.pineapple_raw.protein) / D.shrimp_raw.protein);
      const avoG = Math.round(pos(f - cakes * D.rice_cake.fat - shrimpG * D.shrimp_raw.fat - pineappleG * D.pineapple_raw.fat) / D.avocado_hass.fat);
      return [
        { text: `<strong>Preparation:</strong> Poach the shrimp and chill.${avoG > 5 ? " Spread mashed avocado on the rice cakes." : ""} Serve with the pineapple${avoG > 5 ? "" : " and rice cakes"}.` },
        { name: "Raw Shrimp", category: "proteins", qty: shrimpG, unit: "g", text: `<strong>Shrimp (Raw):</strong> ${shrimpG}g ${toOz(shrimpG)}` },
        { name: "Rice Cakes", category: "starches", qty: cakes, unit: "cakes", text: `<strong>Plain Rice Cakes:</strong> ${riceCakes(cakes)}` },
        { name: "Pineapple", category: "produce", qty: pineappleG, unit: "g", text: `<strong>Pineapple:</strong> ${pineappleG}g` },
        { name: "Hass Avocado", category: "fats", qty: avoG, unit: "g", text: avoG > 5 ? `<strong>Avocado:</strong> ${avoG}g` : `` },
      ];
    },
  },
  {
    id: "l_garlic_tofu_broccoli_vegan", name: "Garlic Tofu & Broccoli Lunch Bowl", slot: "lunch", archetypes: ["vegan", "vegetarian", "pescatarian"], keywords: ["tofu", "broccoli", "edamame", "vegan"],
    build: garlicTofuBroccoli,
  },
  {
    id: "l_lentil_tofu_spinach_vegan", name: "Warm Lentil, Tofu & Spinach Lunch", slot: "lunch", archetypes: ["vegan", "vegetarian", "pescatarian"], keywords: ["lentils", "tofu", "spinach", "vegan"],
    build: lentilTofuSpinach,
  },
  {
    id: "s_baked_tofu_bites_apple_vegan", name: "Baked Tofu Bites & Apple", slot: "snack", archetypes: ["vegan", "vegetarian", "pescatarian"], keywords: ["tofu", "apple", "vegan"],
    build: (p, c, f) => {
      // Tofu carries the protein (and with it the fat: about half as much fat as protein); a pea protein shake tops up a big target.
      const tofuG = Math.round(Math.min((p * 0.95) / D.tofu_extra_firm.protein, (f * 1.6) / D.tofu_extra_firm.fat));
      const appleG = Math.round(pos(c - tofuG * D.tofu_extra_firm.carbs) / D.apple_raw.carbs);
      const powderG = Math.round(pos(p - tofuG * D.tofu_extra_firm.protein - appleG * D.apple_raw.protein) / D.pea_protein.protein);
      return [
        { text: `<strong>Preparation:</strong> Bake the cubed tofu with paprika until crisp, and serve with apple slices.${powderG >= SHAKE_MIN_G ? " Drink the pea protein on the side." : ""}` },
        { name: "Extra Firm Tofu", category: "proteins", qty: tofuG, unit: "g", text: `<strong>Extra Firm Tofu:</strong> ${tofuG}g ${toOz(tofuG)}` },
        { name: "Raw Apple", category: "produce", qty: appleG, unit: "g", text: `<strong>Apple:</strong> ${appleG}g` },
        { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG >= SHAKE_MIN_G ? `<strong>Pea Protein Isolate (Side Shake):</strong> ${powderG}g` : `` },
      ];
    },
  },
  {
    id: "l_lentil_pumpkin_seed_bowl_vegan", name: "Lentil, Spinach & Pumpkin Seed Lunch Bowl", slot: "lunch", archetypes: ["vegan", "vegetarian"], keywords: ["lentils", "spinach", "pumpkin seeds", "vegan", "soy-free"],
    build: lentilPumpkinSeedBowl,
  },
  {
    id: "d_lentil_pumpkin_seed_bowl_vegan", name: "Lentil, Spinach & Pumpkin Seed Bowl", slot: "dinner", archetypes: ["vegan", "vegetarian"], keywords: ["lentils", "spinach", "pumpkin seeds", "vegan", "soy-free"],
    build: lentilPumpkinSeedBowl,
  },
  {
    id: "l_roasted_chickpea_pepper_bowl_vegan", name: "Roasted Chickpea & Pepper Lunch Bowl", slot: "lunch", archetypes: ["vegan", "vegetarian"], keywords: ["chickpeas", "peppers", "zucchini", "vegan", "soy-free"],
    build: chickpeaPepperBowl,
  },
  {
    id: "d_roasted_chickpea_pepper_bowl_vegan", name: "Roasted Chickpea & Pepper Bowl", slot: "dinner", archetypes: ["vegan", "vegetarian"], keywords: ["chickpeas", "peppers", "zucchini", "vegan", "soy-free"],
    build: chickpeaPepperBowl,
  },
  {
    // A big, dairy-free pescatarian breakfast (code review, Dec 1: a 90 g protein breakfast for a celiac, dairy-free pescatarian had nothing): shrimp
    // is almost pure protein, so the eggs and potatoes can stay a normal plate.
    id: "b_shrimp_egg_scramble_potatoes", name: "Shrimp & Egg Breakfast Scramble with Potatoes", slot: "breakfast", archetypes: ["pescatarian", "omnivore", "paleo"], keywords: ["shrimp", "eggs", "potatoes", "scramble", "seafood"],
    build: (p, c, f) => {
      const spinachG = 40;
      const eggs = Math.min(4, Math.max(1, Math.round((f * 0.6) / D.egg_whole_large.fat)));
      const potatoG = Math.round(Math.min(300, (c * 0.75) / D.potato_russet_raw.carbs));
      const berryG = Math.round(pos(c - potatoG * D.potato_russet_raw.carbs - eggs * D.egg_whole_large.carbs - spinachG * D.spinach_raw.carbs) / D.berries_mixed.carbs);
      const shrimpG = Math.round(
        pos(p - eggs * D.egg_whole_large.protein - potatoG * D.potato_russet_raw.protein - spinachG * D.spinach_raw.protein - berryG * D.berries_mixed.protein) / D.shrimp_raw.protein
      );
      const oilG = Math.round(pos(f - eggs * D.egg_whole_large.fat - shrimpG * D.shrimp_raw.fat));
      return [
        { text: `<strong>Preparation:</strong> Roast the diced potatoes${oilG > 2 ? " in olive oil" : ""} until crisp. Sauté the shrimp and spinach, then scramble in the whole eggs.${berryG > 10 ? " Serve with mixed berries." : ""}` },
        { name: "Raw Shrimp", category: "proteins", qty: shrimpG, unit: "g", text: `<strong>Shrimp (Raw):</strong> ${shrimpG}g ${toOz(shrimpG)}` },
        { name: "Whole Eggs", category: "proteins", qty: eggs, unit: "large", text: `<strong>Whole Eggs:</strong> ${eggs} large` },
        { name: "Russet Potatoes", category: "starches", qty: potatoG, unit: "g", text: `<strong>Russet Potatoes (Raw):</strong> ${potatoG}g` },
        { name: "Fresh Spinach", category: "produce", qty: spinachG, unit: "g", text: `<strong>Fresh Spinach:</strong> ${spinachG}g` },
        { name: "Olive Oil", category: "fats", qty: oilG, unit: "g", text: oilG > 2 ? `<strong>Olive Oil:</strong> ${tsp(oilG)}` : `` },
        { name: "Mixed Berries", category: "produce", qty: berryG, unit: "g", text: berryG > 10 ? `<strong>Mixed Berries:</strong> ${berryG}g` : `` },
      ];
    },
  },
  {
    // A soy-free, gluten-free, nut-free vegan breakfast (code review, Dec 1: a celiac vegan with a soy allergy had one breakfast, the quinoa bowl).
    id: "b_cream_of_rice_protein_bowl_vegan", name: "Cream of Rice Protein Bowl with Berries", slot: "breakfast", archetypes: ["vegan", "vegetarian"], keywords: ["cream of rice", "pea protein", "berries", "vegan", "soy-free"],
    build: (p, c, f) => {
      // The fruit at real portions (berries 75 g at least, a banana only from half a banana), and the cream of rice carries the rest of the carbs.
      const berryG = Math.max(75, Math.round((c * 0.25) / D.berries_mixed.carbs));
      const bananaRaw = (c * 0.2) / D.banana_raw.carbs;
      const bananaG = bananaRaw >= 50 ? Math.round(bananaRaw) : 0;
      const riceG = Math.round(Math.min(120, pos(c - berryG * D.berries_mixed.carbs - bananaG * D.banana_raw.carbs) / D.cream_of_rice_dry.carbs));
      const seedG = Math.round(Math.min(40, pos(f - riceG * D.cream_of_rice_dry.fat - 0.02 * p) / D.pumpkin_seeds.fat));
      const powderG = Math.round(
        pos(p - riceG * D.cream_of_rice_dry.protein - berryG * D.berries_mixed.protein - bananaG * D.banana_raw.protein - seedG * D.pumpkin_seeds.protein) / D.pea_protein.protein
      );
      return [
        { text: `<strong>Preparation:</strong> Cook the cream of rice${powderG > 5 ? " and stir in the pea protein" : ""}.${after("Top with", ["mixed berries", bananaG > 10 && "sliced banana", seedG > 2 && "pumpkin seeds"])}` },
        { name: "Cream of Rice (Dry)", category: "starches", qty: riceG, unit: "g", text: `<strong>Cream of Rice (Dry):</strong> ${riceG}g` },
        { name: "Pea Protein Isolate", category: "proteins", qty: powderG, unit: "g", text: powderG > 5 ? `<strong>Pea Protein Isolate:</strong> ${powderG}g` : `` },
        { name: "Mixed Berries", category: "produce", qty: berryG, unit: "g", text: `<strong>Mixed Berries:</strong> ${berryG}g` },
        { name: "Banana", category: "produce", qty: bananaG, unit: "g", text: bananaG > 10 ? `<strong>Banana:</strong> ${bananaG}g` : `` },
        { name: "Pumpkin Seeds", category: "fats", qty: seedG, unit: "g", text: seedG > 2 ? `<strong>Pumpkin Seeds:</strong> ${seedG}g` : `` },
      ];
    },
  },
];
