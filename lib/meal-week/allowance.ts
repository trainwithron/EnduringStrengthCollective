// The coach's AI allowance for the meal planner (lib/ai-budget*, lib/free-tier-server.ts, lib/coach-credits.ts). Pure.
// - Building or rebuilding a week is ONE big use, like a whole meal plan today: a free-tier coach's free use is taken before the model runs, and the plan's credit
//   ("nutrition_plan") is spent once the week is delivered with at least one meal the AI wrote (a week built only from the library is not charged a credit).
// - Ron, Oct 17: a use is given back ONLY when no model call was made (the gate refused before anything was sent). A call that was sent counts, even if it failed.
// - Changing a meal or a day, picking a recipe, locking and rescaling are not big uses: each model call is logged and limited like today's one-meal suggestions
//   (feature meal_plan_slot), with no credit.
import type { MealWeekRequest } from "./types";

export const BIG_USE_ACTIONS: ReadonlySet<MealWeekRequest["action"]> = new Set(["build", "rebuild"]);

export const isBigUse = (action: MealWeekRequest["action"]): boolean => BIG_USE_ACTIONS.has(action);

// The smaller changes that call the model (a day or a meal redone, a meal edited). They take no use and spend no credit, but they run the same READ-ONLY allowance check
// as a build, so a coach with no plan and no credit left cannot make a whole AI week out of them (Dec 4 audit, A1). Lock, pick a recipe and rescale are not in it.
export const SMALL_AI_ACTIONS: ReadonlySet<MealWeekRequest["action"]> = new Set(["redoDay", "editMeal", "redoMeal"]);

export const needsAllowanceCheck = (action: MealWeekRequest["action"]): boolean => isBigUse(action) || SMALL_AI_ACTIONS.has(action);

export interface AllowanceOutcome {
  // give the free-tier use back (only when no model call was made)
  giveBackFreeUse: boolean;
  // spend the plan's credit
  spendCredit: boolean;
  // whether the request is reported as charged
  charged: boolean;
}

export function allowanceOutcome(args: { action: MealWeekRequest["action"]; calls: number; delivered: boolean; aiMeals: number }): AllowanceOutcome {
  if (!isBigUse(args.action)) return { giveBackFreeUse: false, spendCredit: false, charged: args.calls > 0 };
  const giveBackFreeUse = args.calls === 0;
  const spendCredit = args.delivered && args.aiMeals > 0;
  return { giveBackFreeUse, spendCredit, charged: !giveBackFreeUse };
}
