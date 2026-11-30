// Reads one USDA Branded Foods CSV release (a folder holding branded_food.csv, food.csv, nutrient.csv and food_nutrient.csv) into the rows the database takes, the same way for the
// one-off importer (scripts/usda-branded-import.mjs) and the monthly refresh (scripts/usda-branded-refresh.mjs). Every big file is streamed: food_nutrient.csv has tens of millions
// of lines. Never run from inside the data folder.
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { parseCsv } from "./usda-lib.mjs";
import { addBranded, addFoodRow, addNutrientRow, buildBrandedNutrientIndex, createRecordReader, finalizeBranded } from "./usda-branded-lib.mjs";

export const BRANDED_FILES = ["branded_food.csv", "food.csv", "nutrient.csv", "food_nutrient.csv"];

export function missingBrandedFiles(folder) {
  return BRANDED_FILES.filter((f) => !existsSync(join(folder, f)));
}

// Streams a CSV whose quoted fields may hold line breaks, calling onRow with each row as an object.
async function streamCsv(file, onRow, warn) {
  const reader = createRecordReader();
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  let header = null;
  let rows = 0;
  for await (const line of rl) {
    if (line === "" && reader.leftover() === null) continue;
    const cells = reader.push(line);
    if (!cells) continue;
    if (!header) {
      header = cells;
      continue;
    }
    onRow(Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ""])));
    rows++;
  }
  if (reader.leftover() !== null) warn(`${file}: the last record was never closed (a broken file?): skipped`);
  return rows;
}

// { rows, skipped, brandedLines, foodsMatched, warnings }
export async function readBrandedFolder(folder) {
  const warnings = [];
  const warn = (m) => warnings.push(m);
  const index = new Map();
  const brandedLines = await streamCsv(join(folder, "branded_food.csv"), (r) => addBranded(index, r), warn);
  let foodsMatched = 0;
  await streamCsv(
    join(folder, "food.csv"),
    (r) => {
      if (addFoodRow(index, r)) foodsMatched++;
    },
    warn
  );
  const nutrientIndex = buildBrandedNutrientIndex(parseCsv(readFileSync(join(folder, "nutrient.csv"), "utf8")), warn);
  await streamCsv(join(folder, "food_nutrient.csv"), (r) => addNutrientRow(index, nutrientIndex, r), warn);
  const { rows, skipped } = finalizeBranded(index);
  return { rows, skipped, brandedLines, foodsMatched, warnings };
}
