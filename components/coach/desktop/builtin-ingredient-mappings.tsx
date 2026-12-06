"use client";

import { useState } from "react";
import { createBrowserClient } from "@/lib/supabase/client";
import { UsdaFoodPicker } from "./usda-food-picker";
import { checked } from "@/lib/checked-write";

export interface BuiltinIngredientMappingRow {
  key: string;
  label: string;
  usdaFdcId: number | null;
  usdaDescription: string | null;
}

// The 24 retired built-in recipes' shared ingredient vocabulary (kept for the Key nutrients of plans saved with them)
// (lib/builtin-recipe-ingredients.ts) — global, not per-coach, since it's
// shared platform code. Any coach can correct a mapping; changes apply
// to every group's Key nutrients grid immediately.
export function BuiltinIngredientMappings({ initialRows }: { initialRows: BuiltinIngredientMappingRow[] }) {
  const [rows, setRows] = useState(initialRows);
  const [error, setError] = useState<string | null>(null);

  async function handlePicked(key: string, fdcId: number | null, description: string | null) {
    const supabase = createBrowserClient();
    const { data: userData } = await supabase.auth.getUser();
    setError(null);
    // A mapping can be changed only by the coach who made it (or the platform admin): said plainly instead of looking saved.
    const result = await checked(
      supabase
        .from("builtin_ingredient_usda_mappings")
        .upsert({
          ingredient_key: key,
          usda_fdc_id: fdcId,
          mapped_by: userData.user?.id ?? null,
          updated_at: new Date().toISOString(),
        })
        .select("ingredient_key"),
      { expectRows: true, message: "That mapping was made by another coach, so only they can change it. Nothing was saved." }
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, usdaFdcId: fdcId, usdaDescription: description } : r)));
  }

  const mappedCount = rows.filter((r) => r.usdaFdcId).length;

  return (
    <div>
      <p className="font-body text-sm text-steel mb-3">
        {mappedCount}/{rows.length} mapped — these power the Key nutrients estimate for every
        built-in recipe across every coach&apos;s clients.
      </p>
      {error && (
        <p className="font-body text-sm text-rust-ink mb-3" role="alert">
          {error}
        </p>
      )}
      <div className="border border-steel/20 divide-y divide-steel/15">
        {rows.map((row) => (
          <div key={row.key} className="grid grid-cols-[1fr_2fr] gap-3 items-center p-2.5">
            <span className="font-body text-sm text-chalk">{row.label}</span>
            <UsdaFoodPicker
              currentFdcId={row.usdaFdcId}
              currentDescription={row.usdaDescription}
              onPicked={(fdcId, description) => handlePicked(row.key, fdcId, description)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
