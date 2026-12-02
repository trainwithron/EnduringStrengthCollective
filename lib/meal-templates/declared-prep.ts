// Foods that a recipe's PREPARATION TEXT names but that are not an ingredient line. A line is what gets counted, shown in grams and checked against a client's rules; a food
// named only in the preparation text is not counted (the old app never counted it), so every such food is DECLARED here with the reason, and the allergen and diet tags
// read the preparation text as well as the lines (see tags.ts). The diagnostics test fails when the preparation text names a seasoning or an allergen food that is neither a
// line nor declared here, and when a declaration here no longer matches the text.
// Since Dec 1 (client meal plan view, item 6) only pantry staples with no real calories (water, ice, salt, pepper, spices, a clove of garlic, a splash of vinegar, braising
// broth that is not eaten) and the label notes stay here: a food the client has to buy for the dish (the salsa's red onion, a squeeze of lime or lemon, the teriyaki sauce)
// is a counted line (lib/meal-templates/prep-names-printed.test.ts checks every recipe at every size).
export const DECLARED_PREP_FOODS: Record<string, { foods: string[]; reason: string }> = {
  b_ny_strip_eggs_cor: { foods: ["water"], reason: "Water to cook the cream of rice: no calories." },
  b_cherry_oats: { foods: ["vanilla"], reason: "Only the flavour of the whey line (vanilla whey): nothing extra is added." },
  b_tofu_scramble_berries_vegan: { foods: ["turmeric", "nutritional yeast"], reason: "Seasonings for the tofu; a spoonful of nutritional yeast is a few calories." },
  b_ribeye_eggs_carnivore: { foods: ["salt"], reason: "Salt to season the meat; no calories counted." },
  b_chicken_sweet_potato_hash: { foods: ["paprika", "pepper"], reason: "Seasonings; no calories counted." },
  b_berry_almond_whey_bowl: { foods: ["water", "ice"], reason: "A splash of water and ice in the shake: no calories." },
  b_tempeh_oat_bowl_vegan: { foods: ["cinnamon", "soy"], reason: "Seasoning, and the tempeh label note (plain soy tempeh labelled gluten-free): tempeh is soy." },
  b_casein_overnight_pudding: { foods: ["water", "milk"], reason: "The casein can be mixed with water OR milk; the recipe counts the water version, so milk is optional and not counted." },
  l_sirloin_quinoa_slaw: { foods: ["vinegar"], reason: "A splash of vinegar in the slaw." },
  l_ground_beef_patties_carnivore: { foods: ["salt"], reason: "Salt to season the meat; no calories counted." },
  l_shrimp_rice_broccoli_bowl: { foods: ["garlic"], reason: "A clove of garlic." },
  l_ground_beef_cabbage_bowl_keto: { foods: ["salt", "pepper", "garlic"], reason: "Seasonings; no calories counted." },
  d_chuck_roast_mash: { foods: ["broth"], reason: "Beef broth to braise the chuck roast, not counted." },
  d_shrimp_avocado_rice_bowl: { foods: ["chili"], reason: "Chili flakes; no calories counted (the lime juice is a line)." },
  d_seitan_black_bean_chili_bowl_vegan: { foods: ["chili", "spice"], reason: "Chili spices." },
  s_melon_mint_protein: { foods: ["water"], reason: "Cold water for the shake: no calories." },
  s_jerky_eggs_carnivore: { foods: ["salt"], reason: "Salt to season the meat; no calories counted." },
  s_steak_bites_eggs_carnivore: { foods: ["salt"], reason: "Salt to season the steak; no calories counted." },
  // Every canned-tuna recipe ends with the label note (recipes-added.ts TUNA_LABEL_NOTE): water, broth and soy are named only to say what the tin must NOT have.
  s_tuna_rice_cakes_pescatarian: { foods: ["water", "olive oil", "broth", "soy"], reason: "The canned tuna label note (packed in water or olive oil, no soy broth): the packing liquid of the tin, not an added food (the lemon juice is a line)." },
  s_tuna_rice_cakes_pineapple: { foods: ["water", "olive oil", "broth", "soy"], reason: "The canned tuna label note (packed in water or olive oil, no soy broth): the packing liquid of the tin, not an added food (the lemon juice is a line)." },
  s_tuna_stuffed_avocado_keto: { foods: ["water", "broth", "soy"], reason: "The canned tuna label note (packed in water, no soy broth): nothing is added." },
  l_tuna_egg_avocado_lettuce_bowl_keto: { foods: ["water", "broth", "soy"], reason: "The canned tuna label note (packed in water, no soy broth): nothing is added." },
  s_chicken_roasted_chickpeas_grapes: { foods: ["paprika", "salt"], reason: "Seasonings for the roasted chickpeas; no calories counted." },
  s_berry_banana_pea_protein_seeds: { foods: ["water", "ice"], reason: "Cold water and ice for the shake: no calories." },
  s_banana_pb_smoothie_vegan: { foods: ["ice"], reason: "Ice for the smoothie: no calories." },
  d_garlic_tofu_broccoli_vegan: { foods: ["garlic"], reason: "A clove of garlic (no soy sauce: the stir-fry stays gluten-free)." },
  l_garlic_tofu_broccoli_vegan: { foods: ["garlic"], reason: "A clove of garlic (no soy sauce: the stir-fry stays gluten-free)." },
  s_baked_tofu_bites_apple_vegan: { foods: ["paprika"], reason: "Seasoning for the tofu; no calories counted." },
  // Every tempeh recipe ends with the label note (recipes-added.ts TEMPEH_LABEL_NOTE): "plain soy tempeh labelled gluten-free". Tempeh is soy.
  l_tempeh_black_bean_bowl_vegan: { foods: ["soy"], reason: "The tempeh label note: tempeh is soy." },
  l_tempeh_quinoa_buddha_bowl_vegan: { foods: ["soy"], reason: "The tempeh label note: tempeh is soy." },
  d_tempeh_sweet_potato_dinner_bowl_vegan: { foods: ["soy"], reason: "The tempeh label note: tempeh is soy." },
  l_tempeh_lentil_quinoa_bowl_vegan: { foods: ["soy"], reason: "The tempeh label note: tempeh is soy." },
  l_tempeh_edamame_sweet_potato_vegan: { foods: ["soy"], reason: "The tempeh label note: tempeh is soy." },
  d_peanut_tempeh_rice_bowl_vegan: { foods: ["soy"], reason: "The tempeh label note: tempeh is soy." },
  d_tempeh_roasted_veg_vegan: { foods: ["soy"], reason: "The tempeh label note: tempeh is soy." },
};

// Words the allergen vocabulary reads as a food but that, in the preparation text, are the cooking verb for bread that IS a line (toasted sourdough). They are satisfied by a
// bread line in the meal, not declared one by one.
export const BREAD_VERB_WORDS = ["toast"];
export const BREAD_LINE_WORDS = ["sourdough", "bread", "bagel"];
