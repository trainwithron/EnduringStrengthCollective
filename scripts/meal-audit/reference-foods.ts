// The audit's OWN macro reference: per 100 g, by the state the food is weighed in (raw, cooked, dry). Written for this audit from USDA SR Legacy / Foundation values for the
// plain food, independent of the app's matcher (lib/food-matching.ts) and of the app's food table (lib/meal-templates/food-table.ts). An AI ingredient line is matched here by
// the auditor's own patterns, and the state is read from the line's own words ("cooked", "dry", "grilled", "canned"). When a line says no state for a food whose state
// changes its numbers threefold (rice, pasta, quinoa, oats, lentils, beans, potatoes), the line is AMBIGUOUS: the default below is used and the other reading is kept too, so
// the size of the swing can be reported. A line no pattern covers is left out of the independent total (the option is then "partial").

export type State = "raw" | "cooked" | "dry";
type M = [number, number, number, number]; // protein, carbs, fat, kcal per 100 g

interface RefFood {
  id: string;
  re: RegExp;
  raw?: M;
  cooked?: M;
  dry?: M;
  // the state assumed when the line says none
  def: State;
  // true when the line MUST say its state for the amount to mean one thing
  stateMatters?: boolean;
  // grams per unit, when the AI writes "2 large eggs (100g)" this is not needed; used only as a check
}

const R = (id: string, re: RegExp, def: State, v: Partial<Record<State, M>>, stateMatters = false): RefFood => ({ id, re, def, stateMatters, ...v });

// Most specific first: the first pattern that matches the food name wins.
export const REF_FOODS: RefFood[] = [
  // proteins
  R("egg white", /egg whites?|liquid egg white/, "raw", { raw: [10.9, 0.7, 0.2, 52], cooked: [10.9, 0.7, 0.2, 52] }),
  R("egg", /\beggs?\b/, "raw", { raw: [12.6, 0.7, 9.5, 143], cooked: [12.6, 0.7, 9.9, 147] }),
  R("chicken breast", /chicken breast|chicken tenderloin|chicken tender/, "raw", { raw: [22.5, 0, 2.6, 120], cooked: [31, 0, 3.6, 165] }),
  R("chicken thigh", /chicken thigh/, "raw", { raw: [19.7, 0, 3.9, 121], cooked: [24.8, 0, 8.2, 179] }),
  R("ground chicken", /ground chicken/, "raw", { raw: [17.4, 0, 8.1, 143], cooked: [23.3, 0, 10.9, 189] }),
  R("rotisserie chicken", /rotisserie chicken|shredded chicken|chicken \(cooked\)/, "cooked", { cooked: [28, 0, 7, 180], raw: [22.5, 0, 2.6, 120] }),
  R("ground turkey 99", /ground turkey.*99|99.*ground turkey|extra lean ground turkey/, "raw", { raw: [23.6, 0, 2, 112], cooked: [29, 0, 2.5, 135] }),
  R("ground turkey", /ground turkey|turkey mince/, "raw", { raw: [18.7, 0, 8.3, 150], cooked: [27.1, 0, 10.4, 203] }),
  R("turkey breast deli", /deli turkey|sliced turkey|turkey slices|turkey deli/, "cooked", { cooked: [17, 3, 1.7, 98], raw: [17, 3, 1.7, 98] }),
  R("turkey breast", /turkey breast|turkey cutlet|turkey tenderloin/, "raw", { raw: [23.7, 0, 1.5, 111], cooked: [30, 0, 2, 147] }),
  R("ground beef 95", /(?:95|96).*ground beef|ground beef.*(?:95|96)|extra lean ground beef/, "raw", { raw: [21.4, 0, 5, 137], cooked: [26.1, 0, 6.4, 171] }),
  R("ground beef 93", /93.*ground beef|ground beef.*93/, "raw", { raw: [20.9, 0, 7, 152], cooked: [25.5, 0, 8.5, 182] }),
  R("ground beef 90", /90.*ground beef|ground beef.*90|lean ground beef/, "raw", { raw: [20, 0, 10, 176], cooked: [26.1, 0, 11.7, 217] }),
  R("ground beef 85", /85.*ground beef|ground beef.*85/, "raw", { raw: [18.6, 0, 15, 215], cooked: [25.9, 0, 15.6, 250] }),
  R("ground beef 80", /80.*ground beef|ground beef.*80|ground chuck/, "raw", { raw: [17.2, 0, 20, 254], cooked: [25.8, 0, 17.8, 270] }),
  R("ground beef", /ground beef|beef mince/, "raw", { raw: [19, 0, 12.5, 195], cooked: [26, 0, 13.5, 230] }),
  R("bison", /bison|buffalo meat/, "raw", { raw: [20.2, 0, 7.2, 146], cooked: [25.5, 0, 8.6, 179] }),
  R("sirloin", /sirloin|top round|eye of round|lean steak|beef strips|stir fry beef|flank|skirt steak|flat iron|london broil/, "raw", { raw: [21.5, 0, 6, 140], cooked: [29, 0, 8, 200] }),
  R("ribeye", /ribeye|rib eye|new york strip|ny strip|strip steak|t bone|porterhouse/, "raw", { raw: [20, 0, 16, 225], cooked: [26, 0, 19, 280] }),
  R("steak", /steak|beef tenderloin|filet mignon/, "raw", { raw: [21, 0, 8, 160], cooked: [28, 0, 10, 210] }),
  R("chuck trimmed", /chuck.*(?:trimmed|lean)|(?:trimmed|lean).*chuck/, "raw", { raw: [22.1, 0, 4.2, 128], cooked: [32, 0, 6, 190] }),
  R("beef roast", /chuck roast|pot roast|brisket|beef roast/, "raw", { raw: [19, 0, 15, 215], cooked: [28, 0, 15, 250] }),
  R("pork tenderloin", /pork tenderloin|pork loin/, "raw", { raw: [20.7, 0, 3.5, 120], cooked: [26.2, 0, 3.5, 143] }),
  R("pork chop", /pork chop/, "raw", { raw: [21.5, 0, 5, 135], cooked: [27, 0, 7.5, 180] }),
  R("bacon", /\bbacon\b/, "cooked", { cooked: [37, 1.4, 42, 541], raw: [12, 0.7, 42, 417] }),
  R("ham", /\bham\b/, "cooked", { cooked: [16.5, 1.5, 5.5, 120], raw: [16.5, 1.5, 5.5, 120] }),
  R("lamb", /\blamb\b/, "raw", { raw: [20, 0, 14, 210], cooked: [25.5, 0, 16, 250] }),
  R("salmon", /salmon/, "raw", { raw: [20.4, 0, 13.4, 208], cooked: [22.1, 0, 12.4, 206] }),
  R("smoked salmon", /smoked salmon|lox/, "cooked", { cooked: [18.3, 0, 4.3, 117] }),
  R("tuna canned", /canned tuna|tuna.*(?:canned|can|water|drained|pouch)|(?:canned|can).*tuna|tuna packed/, "cooked", { cooked: [25.5, 0, 0.8, 116], raw: [25.5, 0, 0.8, 116] }),
  R("tuna steak", /\btuna\b/, "raw", { raw: [24.4, 0, 0.5, 109], cooked: [29.2, 0, 0.6, 130] }),
  R("cod", /\bcod\b|haddock|pollock|white fish|whitefish|halibut|sole|flounder|tilapia|mahi|sea bass|snapper|barramundi/, "raw", { raw: [18.5, 0, 1.2, 90], cooked: [23.5, 0, 1.7, 115] }),
  R("trout", /trout|arctic char/, "raw", { raw: [20.8, 0, 6.6, 141], cooked: [26.6, 0, 8.5, 190] }),
  R("sardines", /sardine/, "cooked", { cooked: [24.6, 0, 11.5, 208] }),
  R("shrimp", /shrimp|prawn/, "raw", { raw: [20.1, 0, 0.5, 85], cooked: [24, 0.2, 0.3, 99] }),
  R("scallops", /scallop/, "raw", { raw: [12.1, 3.2, 0.5, 69], cooked: [20.5, 5.4, 0.8, 111] }),
  R("greek yogurt nonfat", /greek yogurt.*(?:nonfat|non fat|fat free|0 ?%)|(?:nonfat|non fat|fat free|0 ?%).*greek yogurt/, "raw", { raw: [10.3, 3.6, 0.4, 59] }),
  R("greek yogurt 2", /greek yogurt.*2 ?%|2 ?%.*greek yogurt|low ?fat greek yogurt/, "raw", { raw: [9.9, 3.9, 2, 73] }),
  R("greek yogurt whole", /greek yogurt.*(?:whole|full fat|5 ?%)|(?:whole milk|full fat).*greek yogurt/, "raw", { raw: [9, 4, 5, 97] }),
  R("greek yogurt", /greek yogurt|skyr|icelandic yogurt/, "raw", { raw: [10, 3.7, 0.8, 63] }),
  R("coconut yogurt", /coconut yogurt|dairy free yogurt|plant based yogurt/, "raw", { raw: [0.5, 9, 9, 120] }),
  R("soy yogurt", /soy yogurt/, "raw", { raw: [3.5, 6, 2, 60] }),
  R("plain yogurt", /\byogurt\b|\byoghurt\b/, "raw", { raw: [5.7, 7.7, 1.6, 63] }),
  R("cottage cheese", /cottage cheese/, "raw", { raw: [11, 4.3, 2.3, 84] }),
  R("cream cheese", /cream cheese/, "raw", { raw: [6.2, 5.5, 34, 350] }),
  R("ricotta", /ricotta/, "raw", { raw: [11.4, 5.1, 7.9, 138] }),
  R("feta", /feta/, "raw", { raw: [14.2, 4.1, 21.3, 264] }),
  R("parmesan", /parmesan|parmigiano|pecorino/, "raw", { raw: [35.8, 3.2, 25.8, 392] }),
  R("mozzarella", /mozzarella|string cheese/, "raw", { raw: [24.3, 2.8, 15.9, 254] }),
  R("cheddar", /cheddar|monterey jack|pepper jack|colby|mexican cheese|shredded cheese|swiss cheese|gouda|cheese/, "raw", { raw: [24.5, 1.5, 32, 400] }),
  R("almond milk", /almond milk/, "raw", { raw: [0.6, 0.3, 1.2, 15] }),
  R("oat milk", /oat milk/, "raw", { raw: [1, 6.5, 2.75, 50] }),
  R("soy milk", /soy milk|soymilk/, "raw", { raw: [2.9, 1.7, 1.7, 33] }),
  R("coconut milk canned", /coconut milk.*(?:canned|full fat)|canned coconut milk|coconut cream/, "raw", { raw: [2.3, 5.5, 23.8, 230] }),
  R("light coconut milk", /light coconut milk/, "raw", { raw: [0.6, 2.8, 6.5, 73] }),
  R("coconut milk", /coconut milk/, "raw", { raw: [2, 4, 18, 180] }),
  R("skim milk", /skim milk|nonfat milk|fat free milk/, "raw", { raw: [3.4, 5, 0.1, 34] }),
  R("2% milk", /2 ?% milk|reduced fat milk|low ?fat milk|1 ?% milk/, "raw", { raw: [3.3, 4.8, 2, 50] }),
  R("milk", /whole milk|\bmilk\b/, "raw", { raw: [3.2, 4.8, 3.3, 61] }),
  R("nutritional yeast", /nutritional yeast/, "dry", { dry: [50, 36, 4, 325] }),
  R("salt", /^(?:sea |kosher |table )?salt$|^salt and pepper$/, "raw", { raw: [0, 0, 0, 0] }),
  R("plant protein", /pea protein|plant protein|vegan protein|soy protein isolate|rice protein/, "raw", { raw: [78, 5, 6, 380] }),
  R("whey", /whey|protein powder|protein scoop|casein/, "raw", { raw: [80, 8, 4, 380] }),
  R("collagen", /collagen/, "raw", { raw: [90, 0, 0, 360] }),
  R("tofu extra firm", /extra firm tofu|tofu.*extra firm|firm tofu|tofu.*firm/, "raw", { raw: [17.3, 2.8, 8.7, 144], cooked: [17.3, 2.8, 8.7, 144] }),
  R("silken tofu", /silken tofu/, "raw", { raw: [4.8, 2.9, 2.7, 55] }),
  R("tofu", /\btofu\b/, "raw", { raw: [15, 2.5, 8, 135], cooked: [15, 2.5, 8, 135] }),
  R("tempeh", /tempeh/, "raw", { raw: [20.3, 7.6, 10.8, 192], cooked: [20.3, 7.6, 10.8, 192] }),
  R("seitan", /seitan/, "raw", { raw: [25, 4, 2, 130], cooked: [25, 4, 2, 130] }),
  R("edamame", /edamame/, "cooked", { cooked: [11.9, 8.9, 5.2, 121], raw: [11.9, 8.9, 5.2, 121] }),
  R("tvp", /\btvp\b|textured vegetable protein/, "dry", { dry: [51, 30, 1, 330] }),
  R("beef jerky", /jerky/, "cooked", { cooked: [33, 11, 25.6, 410] }),
  // starches
  R("brown rice", /brown rice(?! cake| pasta| noodle| protein)|wild rice/, "cooked", { cooked: [2.6, 23, 0.9, 112], dry: [7.5, 76.2, 2.7, 367], raw: [7.5, 76.2, 2.7, 367] }, true),
  R("cauliflower rice", /cauliflower rice|riced cauliflower/, "raw", { raw: [1.9, 5, 0.3, 25], cooked: [1.9, 5, 0.3, 25] }),
  R("white rice", /white rice|jasmine rice|basmati rice|sushi rice|\brice\b(?! cake| noodle| paper| vinegar| cracker| flour| milk| protein| pasta)/, "cooked", { cooked: [2.7, 28.2, 0.3, 130], dry: [7.1, 80, 0.7, 365], raw: [7.1, 80, 0.7, 365] }, true),
  R("quinoa", /quinoa/, "cooked", { cooked: [4.4, 21.3, 1.9, 120], dry: [14.1, 64.2, 6.1, 368], raw: [14.1, 64.2, 6.1, 368] }, true),
  R("oats", /\boats?\b|oatmeal|porridge oats|steel cut/, "dry", { dry: [13.2, 67.7, 6.5, 379], raw: [13.2, 67.7, 6.5, 379], cooked: [2.5, 12, 1.5, 71] }),
  R("rice noodles", /rice noodle|vermicelli|pad thai noodle/, "cooked", { cooked: [1.8, 24, 0.2, 108], dry: [6, 80, 0.6, 364] }, true),
  R("whole wheat pasta", /whole wheat pasta|whole grain pasta|whole wheat spaghetti|whole wheat penne/, "cooked", { cooked: [6, 30, 1.7, 149], dry: [13.9, 72, 2.5, 352] }, true),
  R("chickpea pasta", /chickpea pasta|lentil pasta|bean pasta/, "dry", { dry: [21, 57, 6, 360], cooked: [8, 22, 2.3, 140] }, true),
  R("gluten free pasta", /gluten free pasta|rice pasta|brown rice pasta|corn pasta/, "dry", { dry: [7.5, 79, 2, 360], cooked: [3, 31, 0.8, 145] }, true),
  R("zucchini noodles", /zucchini noodle|zoodle|shirataki|konjac noodle/, "raw", { raw: [1.2, 3.1, 0.3, 17], cooked: [1.2, 3.1, 0.3, 17] }),
  R("pasta", /pasta|spaghetti|penne|linguine|fettuccine|macaroni|rigatoni|fusilli|rotini|orzo|farfalle|noodle/, "cooked", { cooked: [5.8, 30.9, 0.9, 158], dry: [13, 75, 1.5, 371] }, true),
  R("couscous", /couscous/, "cooked", { cooked: [3.8, 23.2, 0.2, 112], dry: [12.8, 77.4, 0.6, 376] }, true),
  R("sweet potato", /sweet potato|yam/, "raw", { raw: [1.6, 20.1, 0.1, 86], cooked: [2, 20.7, 0.2, 90] }),
  R("potato", /potato/, "raw", { raw: [2, 17.5, 0.1, 77], cooked: [2.5, 21, 0.1, 93] }),
  R("lentils", /lentil/, "cooked", { cooked: [9, 20.1, 0.4, 116], dry: [24.6, 63.4, 1.1, 352], raw: [24.6, 63.4, 1.1, 352] }, true),
  R("chickpea flour", /chickpea flour|besan|gram flour/, "dry", { dry: [22.4, 57.8, 6.7, 387] }),
  R("chickpeas", /chickpea|garbanzo/, "cooked", { cooked: [8.9, 27.4, 2.6, 164], dry: [20.5, 63, 6, 378], raw: [20.5, 63, 6, 378] }, true),
  R("black beans", /black bean|kidney bean|pinto bean|cannellini|white bean|navy bean|refried bean|(?<!green |string |coffee |vanilla |butter )\bbeans?\b/, "cooked", { cooked: [8.9, 23.7, 0.5, 132], dry: [21.6, 62.4, 1.4, 341], raw: [21.6, 62.4, 1.4, 341] }, true),
  R("hummus", /hummus/, "raw", { raw: [7.9, 14.3, 9.6, 166] }),
  R("corn tortilla", /corn tortilla/, "cooked", { cooked: [5.7, 44.6, 2.9, 218] }),
  R("low carb tortilla", /low carb (?:tortilla|wrap)|keto (?:tortilla|wrap)/, "cooked", { cooked: [15, 45, 8, 230] }),
  R("flour tortilla", /tortilla|\bwrap\b/, "cooked", { cooked: [8.3, 49.7, 7.7, 306] }),
  R("gf bread", /gluten free bread/, "cooked", { cooked: [6, 47, 5, 260] }),
  R("whole wheat bread", /whole wheat bread|whole grain bread|wholemeal|ezekiel|sprouted bread|multigrain bread/, "cooked", { cooked: [12.3, 43.1, 3.6, 252] }),
  R("bread", /sourdough|bread|toast|bagel|english muffin|pita|naan|\bbun\b|roll/, "cooked", { cooked: [9, 50, 3.3, 266] }),
  R("rice cake", /rice cake/, "cooked", { cooked: [8.2, 81.5, 2.8, 387] }),
  R("granola", /granola|muesli/, "dry", { dry: [10, 64, 20, 471] }),
  R("cereal", /cereal|bran flakes|cheerios|corn flakes/, "dry", { dry: [9, 82, 3, 375] }),
  // fruit
  R("banana", /banana/, "raw", { raw: [1.1, 22.8, 0.3, 89] }),
  R("apple", /\bapples?\b/, "raw", { raw: [0.3, 13.8, 0.2, 52] }),
  R("blueberries", /blueberr/, "raw", { raw: [0.7, 14.5, 0.3, 57] }),
  R("strawberries", /strawberr/, "raw", { raw: [0.7, 7.7, 0.3, 32] }),
  R("raspberries", /raspberr/, "raw", { raw: [1.2, 11.9, 0.7, 52] }),
  R("mixed berries", /berr/, "raw", { raw: [0.8, 11, 0.4, 48] }),
  R("mango", /mango/, "raw", { raw: [0.8, 15, 0.4, 60] }),
  R("pineapple", /pineapple/, "raw", { raw: [0.5, 13.1, 0.1, 50] }),
  R("orange", /\boranges?\b|clementine|mandarin/, "raw", { raw: [0.9, 11.8, 0.1, 47] }),
  R("dates", /\bdates?\b|medjool/, "raw", { raw: [1.8, 75, 0.2, 277] }),
  R("raisins", /raisin/, "raw", { raw: [3.1, 79.2, 0.5, 299] }),
  R("peach", /peach|nectarine/, "raw", { raw: [0.9, 9.5, 0.3, 39] }),
  R("pear", /\bpears?\b/, "raw", { raw: [0.4, 15.2, 0.1, 57] }),
  R("grapes", /grape(?!fruit)/, "raw", { raw: [0.7, 18.1, 0.2, 69] }),
  R("cherries", /cherr/, "raw", { raw: [1.1, 16, 0.2, 63] }),
  R("melon", /cantaloupe|honeydew|melon/, "raw", { raw: [0.8, 8.2, 0.2, 34] }),
  R("plum", /\bplums?\b/, "raw", { raw: [0.7, 11.4, 0.3, 46] }),
  R("kiwi", /kiwi/, "raw", { raw: [1.1, 14.7, 0.5, 61] }),
  // vegetables
  R("spinach", /spinach/, "raw", { raw: [2.9, 3.6, 0.4, 23], cooked: [3, 3.8, 0.3, 23] }),
  R("broccoli", /broccoli/, "raw", { raw: [2.8, 6.6, 0.4, 34], cooked: [2.4, 7.2, 0.4, 35] }),
  R("bell pepper", /bell pepper|red pepper|green pepper|yellow pepper|peppers/, "raw", { raw: [1, 6, 0.3, 31], cooked: [1, 6, 0.3, 31] }),
  R("onion", /onion|shallot|scallion|green onion/, "raw", { raw: [1.1, 9.3, 0.1, 40], cooked: [1.4, 10, 0.2, 44] }),
  R("tomato", /tomato/, "raw", { raw: [0.9, 3.9, 0.2, 18], cooked: [0.9, 4, 0.2, 18] }),
  R("salsa", /salsa|pico de gallo/, "raw", { raw: [1.5, 6.6, 0.2, 36] }),
  R("zucchini", /zucchini|courgette|summer squash/, "raw", { raw: [1.2, 3.1, 0.3, 17], cooked: [1.1, 2.7, 0.4, 15] }),
  R("mushrooms", /mushroom|portobello|cremini|shiitake/, "raw", { raw: [3.1, 3.3, 0.3, 22], cooked: [3.6, 4.3, 0.3, 28] }),
  R("asparagus", /asparagus/, "raw", { raw: [2.2, 3.9, 0.1, 20], cooked: [2.4, 4.1, 0.2, 22] }),
  R("green beans", /green bean|string bean/, "raw", { raw: [1.8, 7, 0.2, 31], cooked: [1.9, 7.9, 0.3, 35] }),
  R("cauliflower", /cauliflower/, "raw", { raw: [1.9, 5, 0.3, 25], cooked: [1.8, 4.1, 0.5, 23] }),
  R("kale", /kale/, "raw", { raw: [2.9, 4.4, 1.5, 35], cooked: [1.9, 5.6, 0.4, 28] }),
  R("carrots", /carrot/, "raw", { raw: [0.9, 9.6, 0.2, 41], cooked: [0.8, 8.2, 0.2, 35] }),
  R("cucumber", /cucumber/, "raw", { raw: [0.7, 3.6, 0.1, 15] }),
  R("lettuce", /lettuce|romaine|mixed greens|salad greens|spring mix|arugula|leafy greens|greens/, "raw", { raw: [1.4, 3.4, 0.3, 18] }),
  R("cabbage", /cabbage|slaw|coleslaw mix|bok choy/, "raw", { raw: [1.3, 5.8, 0.1, 25], cooked: [1.3, 5.5, 0.1, 23] }),
  R("brussels", /brussels/, "raw", { raw: [3.4, 9, 0.3, 43], cooked: [2.6, 7.1, 0.5, 36] }),
  R("corn", /\bcorn\b(?! tortilla| flour| pasta)/, "cooked", { cooked: [3.4, 21, 1.5, 96], raw: [3.3, 18.7, 1.4, 86] }),
  R("peas", /\bpeas\b|green peas|snap peas|snow peas/, "raw", { raw: [5.4, 14.5, 0.4, 81], cooked: [5.4, 15.6, 0.2, 84] }),
  R("squash", /butternut|squash|pumpkin(?! seed)/, "raw", { raw: [1, 11.7, 0.1, 45], cooked: [0.9, 10.5, 0.1, 40] }),
  R("eggplant", /eggplant|aubergine/, "raw", { raw: [1, 5.9, 0.2, 25], cooked: [0.8, 8.7, 0.2, 35] }),
  R("celery", /celery/, "raw", { raw: [0.7, 3, 0.2, 14] }),
  R("avocado", /avocado(?! oil)|guacamole/, "raw", { raw: [2, 8.5, 14.7, 160] }),
  R("olives", /olives?\b(?! oil)/, "raw", { raw: [0.8, 6, 10.7, 115] }),
  // fats, nuts, seeds, sweeteners
  R("olive oil", /olive oil|avocado oil|vegetable oil|canola oil|sesame oil|cooking oil|\boil\b/, "raw", { raw: [0, 0, 100, 884] }),
  R("coconut oil", /coconut oil|mct oil/, "raw", { raw: [0, 0, 99, 862] }),
  R("ghee", /ghee/, "raw", { raw: [0.3, 0, 99.5, 876] }),
  R("peanut butter", /peanut butter|pb2/, "raw", { raw: [22.2, 22.3, 51.4, 588] }),
  R("almond butter", /almond butter|cashew butter|nut butter|sunflower (?:seed )?butter|seed butter/, "raw", { raw: [21, 18.8, 55.5, 614] }),
  R("butter", /\bbutter\b/, "raw", { raw: [0.9, 0.1, 81, 717] }),
  R("almonds", /almond(?! milk| flour| butter)/, "raw", { raw: [21.2, 21.6, 49.9, 579] }),
  R("almond flour", /almond flour/, "raw", { raw: [21.4, 21.4, 50, 571] }),
  R("walnuts", /walnut|pecan/, "raw", { raw: [15.2, 13.7, 65.2, 654] }),
  R("cashews", /cashew/, "raw", { raw: [18.2, 30.2, 43.9, 553] }),
  R("pistachios", /pistachio/, "raw", { raw: [20.2, 27.2, 45.3, 560] }),
  R("macadamia", /macadamia/, "raw", { raw: [7.9, 13.8, 75.8, 718] }),
  R("peanuts", /peanut/, "raw", { raw: [25.8, 16.1, 49.2, 567] }),
  R("chia", /chia/, "raw", { raw: [16.5, 42.1, 30.7, 486] }),
  R("flax", /flax/, "raw", { raw: [18.3, 28.9, 42.2, 534] }),
  R("hemp", /hemp (?:seed|heart)/, "raw", { raw: [31.6, 8.7, 48.8, 553] }),
  R("pumpkin seeds", /pumpkin seed|pepita/, "raw", { raw: [30.2, 10.7, 49, 559] }),
  R("sunflower seeds", /sunflower seed/, "raw", { raw: [20.8, 20, 51.5, 584] }),
  R("sesame", /sesame seed|tahini/, "raw", { raw: [17.7, 23.5, 49.7, 573] }),
  R("coconut flakes", /coconut (?:flakes|shreds|shredded)|shredded coconut|unsweetened coconut/, "raw", { raw: [6.9, 23.7, 64.5, 660] }),
  R("dark chocolate", /dark chocolate|cacao nibs|chocolate chip/, "raw", { raw: [7.8, 45.9, 42.6, 598] }),
  R("cocoa", /cocoa powder|cacao powder/, "raw", { raw: [19.6, 57.9, 13.7, 228] }),
  R("honey", /honey/, "raw", { raw: [0.3, 82.4, 0, 304] }),
  R("maple syrup", /maple syrup|agave/, "raw", { raw: [0, 67, 0.1, 260] }),
  R("sour cream", /sour cream/, "raw", { raw: [2.4, 4.6, 19.4, 198] }),
  R("heavy cream", /heavy cream|whipping cream/, "raw", { raw: [2.8, 2.8, 36, 340] }),
  R("mayo", /mayo/, "raw", { raw: [1, 0.6, 75, 680] }),
  R("soy sauce", /soy sauce|tamari|coconut aminos|liquid aminos/, "raw", { raw: [8, 5, 0.1, 53] }),
  R("lemon/lime juice", /lemon|lime/, "raw", { raw: [0.4, 7, 0.2, 25] }),
  R("broth", /broth|stock/, "raw", { raw: [1.5, 0.5, 0.5, 10] }),
  R("vinegar", /vinegar|mustard|hot sauce|sriracha|spice|seasoning|herbs|garlic|ginger|cumin|paprika|cinnamon|salt|pepper|cilantro|parsley|basil|oregano|chili flakes/, "raw", { raw: [2, 8, 1, 50] }),
];

export interface RefLine {
  id: string;
  state: State;
  ambiguous: boolean;
  // macros of this line at the stated (or default) state
  m: { protein: number; carbs: number; fat: number; kcal: number };
  // the other reading for an ambiguous line (cooked vs dry), so the swing can be reported
  alt?: { state: State; protein: number; carbs: number; fat: number; kcal: number };
}

const COOKED_WORDS = /\b(?:cooked|grilled|baked|roasted|boiled|steamed|sauteed|sautéed|seared|pan seared|broiled|poached|scrambled|stir fried|air fried|fried|canned|drained|rinsed|shredded rotisserie|leftover|prepared)\b/;
const DRY_WORDS = /\b(?:dry|dried|uncooked|raw weight|dry weight)\b/;
const RAW_WORDS = /\b(?:raw|uncooked|fresh)\b/;

// The grams in a line, read by the audit (anywhere in the line, not only after the colon). Null when it says none.
export function auditGrams(line: string): number | null {
  const m = line.match(/(\d+(?:\.\d+)?)\s*(?:g|grams?)\b/i);
  if (m) return parseFloat(m[1]);
  // v2: a count of eggs with no grams ("Egg: 2 large") is 50 g an egg; a seasoning "to taste" is nothing
  const eggs = line.match(/\beggs?\b[^:]*:\s*(\d+)\s*(?:large|medium|whole|eggs?)?\b/i);
  if (eggs) return parseInt(eggs[1], 10) * 50;
  if (/to taste|pinch|dash/i.test(line) && !/\d+\s*(?:g|ml)\b/i.test(line)) return 0;
  return null;
}

export function refLine(name: string, rawLine: string, grams: number): RefLine | null {
  const n = name.toLowerCase().replace(/[^a-z0-9% ]+/g, " ").replace(/\s+/g, " ");
  const full = rawLine.toLowerCase();
  const food = REF_FOODS.find((f) => f.re.test(n)) ?? null;
  if (!food) return null;
  let state: State | null = null;
  if (DRY_WORDS.test(full) && (food.dry || food.raw)) state = food.dry ? "dry" : "raw";
  else if (COOKED_WORDS.test(full) && food.cooked) state = "cooked";
  else if (RAW_WORDS.test(full) && (food.raw || food.dry)) state = food.raw ? "raw" : "dry";
  const ambiguous = state === null && !!food.stateMatters;
  const use = state ?? food.def;
  const v = food[use] ?? food.raw ?? food.cooked ?? food.dry!;
  const k = grams / 100;
  const out: RefLine = { id: food.id, state: use, ambiguous, m: { protein: v[0] * k, carbs: v[1] * k, fat: v[2] * k, kcal: v[3] * k } };
  if (ambiguous) {
    const altState: State = use === "cooked" ? "dry" : "cooked";
    const a = food[altState];
    if (a) out.alt = { state: altState, protein: a[0] * k, carbs: a[1] * k, fat: a[2] * k, kcal: a[3] * k };
  }
  return out;
}

// What the app's matched USDA description says about the state, to compare with the line's own words.
export function descState(desc: string | null): State | null {
  if (!desc) return null;
  const d = desc.toLowerCase();
  if (/\b(?:cooked|roasted|grilled|baked|boiled|broiled|braised|steamed|prepared|canned|drained|fried|stewed|scrambled)\b/.test(d)) return "cooked";
  if (/\b(?:dry|dried|uncooked)\b/.test(d)) return "dry";
  if (/\braw\b/.test(d)) return "raw";
  return null;
}

export function lineState(rawLine: string): State | null {
  const full = rawLine.toLowerCase();
  if (DRY_WORDS.test(full)) return "dry";
  if (COOKED_WORDS.test(full)) return "cooked";
  if (RAW_WORDS.test(full)) return "raw";
  return null;
}
