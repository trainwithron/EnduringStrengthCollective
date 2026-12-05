"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { compileGroceryList, dayRuns, groceryListText, isUnbrokenRun, stapleId, weekMondayOf, weekdayShort, type GroceryItem, type GroceryOptions, type PlanDay } from "@/lib/grocery-list";

// The shopping list from the SAVED meal plan (spec C9): the same food across every meal and day added into one line, bought in the form the recipe uses, grouped by store aisle, with
// what to buy and its weight. Tap the box to put an item in the cart: it is struck through and moves to "In cart" at the bottom (tap again to take it out). Tap the food to see which
// meals and days use it. Staples (salt, pepper, spices, cooking spray, water) are listed apart, to check at home. The checks are kept on this device only, per plan week. Share as
// text sends the list in plain words (or copies it where sharing is not offered); Print prints just this list.
export function GroceryListPanel({
  days,
  clientName,
  metric,
  audience = "coach",
  storageKey: baseKey,
  trainingWeekdays = null,
}: {
  days: PlanDay[];
  clientName: string;
  metric: boolean;
  audience?: "coach" | "client";
  storageKey?: string;
  // The client's training weekdays (0 Sunday .. 6 Saturday), from their program. A carb-cycling plan then counts each day's own menu. Without them, a "Training days a week" picker.
  trainingWeekdays?: number[] | null;
}) {
  const uid = useId();
  const allDates = useMemo(() => days.map((d) => d.date), [days]);
  // The checks belong to one client and one plan week (the Monday the list starts in), so they last from one day to the next during the week and start fresh the next week.
  const storageKey = baseKey && days.length > 0 ? `${baseKey}:${weekMondayOf(allDates[0])}` : undefined;
  const [mode, setMode] = useState<NonNullable<GroceryOptions["mode"]>>("featured");
  const [trainingDays, setTrainingDays] = useState(4);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [pickingDays, setPickingDays] = useState(false);
  const [hideChecked, setHideChecked] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareFallback, setShareFallback] = useState<string | null>(null);
  const [touchDevice, setTouchDevice] = useState(false);
  const [inCart, setInCart] = useState<Set<string>>(new Set());
  // The checks from this device (a private window, or storage that is blocked, simply starts with none).
  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = window.localStorage.getItem(storageKey);
      setInCart(raw ? new Set((JSON.parse(raw) as unknown[]).filter((x): x is string => typeof x === "string")) : new Set());
    } catch {
      /* no saved checks */
    }
  }, [storageKey]);
  function toggle(id: string) {
    const next = new Set(inCart);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setInCart(next);
    if (storageKey) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify([...next]));
      } catch {
        /* kept for this visit only */
      }
    }
  }
  // "Copied" goes away after two seconds; the timer is cleared if the list closes first.
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
  }, []);
  // When sharing and copying both fail, the list's text is shown selected, ready to copy by hand.
  const fallbackRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (shareFallback && fallbackRef.current) {
      fallbackRef.current.focus();
      fallbackRef.current.select();
    }
  }, [shareFallback]);

  const selected = useMemo(() => picked ?? new Set(allDates), [picked, allDates]);
  const shownDays = useMemo(() => days.filter((d) => selected.has(d.date)), [days, selected]);
  const weekdaysKnown = Array.isArray(trainingWeekdays) && trainingWeekdays.length > 0;
  const hasCycling = days.some((d) => Array.isArray(d.meals.train) && d.meals.train.length > 0 && Array.isArray(d.meals.rest) && d.meals.rest.length > 0);
  const list = useMemo(
    () => compileGroceryList(shownDays, { mode, trainingWeekdays: weekdaysKnown ? trainingWeekdays : null, trainingDaysPerWeek: trainingDays, metric }),
    [shownDays, mode, weekdaysKnown, trainingWeekdays, trainingDays, metric]
  );
  const you = audience === "client" ? "you" : "they";
  const your = audience === "client" ? "your" : "their";
  const title = audience === "client" ? "Shopping list" : `Shopping list for ${clientName}`;
  // "Next 7 days · Tue–Mon" when the list is an unbroken run of days; otherwise just the days themselves ("Mon and Wed").
  const unbroken = list.dates.length > 1 && isUnbrokenRun(list.dates);
  const daysPart = unbroken ? `Next ${list.dates.length} days · ${dayRuns(list.dates)}` : dayRuns(list.dates);
  const rangeLine = `${daysPart} · ${list.itemCount} ${list.itemCount === 1 ? "item" : "items"}`;

  async function share() {
    const text = groceryListText(list, title, inCart, rangeLine);
    setShareFallback(null);
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title, text });
        return;
      }
    } catch (e) {
      // The person closed the share sheet: nothing else to do.
      if ((e as { name?: string })?.name === "AbortError") return;
    }
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") throw new Error("no clipboard");
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Neither sharing nor copying works here: show the text, selected, to copy by hand (long-press on a touch screen, select and copy with a mouse).
      setCopied(false);
      try {
        setTouchDevice(window.matchMedia("(pointer: coarse)").matches);
      } catch {
        setTouchDevice(false);
      }
      setShareFallback(text);
    }
  }

  function toggleDay(date: string) {
    const next = new Set(selected);
    if (next.has(date)) next.delete(date);
    else next.add(date);
    setPicked(next);
  }

  const anyMeals = days.some((d) => (["daily", "train", "rest"] as const).some((b) => Array.isArray(d.meals[b]) && d.meals[b].length > 0));
  if (!anyMeals) {
    return (
      <p className="font-body text-sm text-steel border border-steel/20 p-4">
        {audience === "client" ? "Your coach hasn't saved a meal plan for the coming week yet. Your shopping list appears here once they do." : "No saved meal plan for the coming week yet. Build the week above and the shopping list appears here."}
      </p>
    );
  }

  const toBuy = list.aisles.map((a) => ({ ...a, items: a.items.filter((i) => !inCart.has(i.id)) })).filter((a) => a.items.length > 0);
  const cart = list.aisles.flatMap((a) => a.items.filter((i) => inCart.has(i.id)));
  const rowIndex = new Map(list.aisles.flatMap((a) => a.items).map((i, n) => [i.id, n]));
  const btn = "min-h-[44px] px-4 border border-steel/40 text-chalk font-body text-sm";

  const row = (i: GroceryItem) => {
    const got = inCart.has(i.id);
    const open = openId === i.id;
    const detailId = `${uid}-used-${rowIndex.get(i.id) ?? 0}`;
    return (
      <li key={i.id} className="flex items-start border-t border-steel/15 first:border-t-0">
        <label className="flex items-center justify-center min-w-[44px] min-h-[44px] cursor-pointer shrink-0">
          <input type="checkbox" checked={got} onChange={() => toggle(i.id)} className="w-5 h-5 accent-rust" />
          <span className="sr-only">In cart: {i.name}</span>
        </label>
        <div className="flex-1 min-w-0">
          <button
            type="button"
            onClick={() => setOpenId(open ? null : i.id)}
            aria-expanded={open}
            aria-controls={detailId}
            className="w-full min-h-[44px] py-2 pr-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-left font-body"
          >
            <span className={`text-base ${got ? "text-steel line-through" : "text-chalk"}`} data-in-cart={got ? "yes" : undefined}>
              {i.name}
            </span>
            <span className={`text-sm [font-variant-numeric:tabular-nums] ${got ? "text-steel line-through" : "text-steel"}`}>{i.amount}</span>
          </button>
          <p id={detailId} hidden={!open} className="font-body text-sm text-steel pb-2 pr-2">
            Used in: {i.usedIn}
          </p>
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-3" id="grocery-print">
      <style>{`@media print { body * { visibility: hidden; } #grocery-print, #grocery-print * { visibility: visible; } #grocery-print { position: absolute; left: 0; top: 0; width: 100%; color: #000; background: #fff; } #grocery-print .no-print { display: none !important; } }`}</style>
      <h3 className="font-display uppercase text-sm tracking-wide hidden print:block">{title}</h3>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="font-body text-sm text-chalk [font-variant-numeric:tabular-nums]">{rangeLine}</p>
        <button type="button" onClick={() => setPickingDays((v) => !v)} aria-expanded={pickingDays} aria-controls={`${uid}-days`} className="no-print min-h-[44px] px-2 font-body text-sm text-rust-ink underline underline-offset-2">
          Change days
        </button>
      </div>
      <fieldset id={`${uid}-days`} hidden={!pickingDays} className="no-print border border-steel/20 p-3">
          <legend className="font-body text-sm text-chalk px-1">Days to shop for</legend>
          <div className="flex flex-wrap gap-x-4">
            {days.map((d) => (
              <label key={d.date} className="flex items-center gap-2 min-h-[44px] font-body text-sm text-chalk cursor-pointer">
                <input type="checkbox" checked={selected.has(d.date)} onChange={() => toggleDay(d.date)} className="w-5 h-5 accent-rust" />
                {weekdayShort(d.date)} {Number(d.date.slice(8, 10))}
              </label>
            ))}
          </div>
        </fieldset>
      <div className="no-print flex flex-wrap items-center gap-2">
        <button type="button" onClick={share} className={btn}>
          Share as text
        </button>
        <button type="button" onClick={() => setHideChecked((v) => !v)} aria-pressed={hideChecked} className={btn}>
          Hide checked
        </button>
        <button type="button" onClick={() => window.print()} className={btn}>
          Print
        </button>
      </div>
      {/* Always in the page (sr-only while empty, never display:none) so screen readers hear the message when it arrives. */}
      <p role="status" aria-live="polite" className={copied || shareFallback ? "no-print font-body text-sm text-chalk" : "sr-only"}>
        {copied ? "Copied" : shareFallback ? (touchDevice ? "Couldn't share. Long-press to copy." : "Couldn't share. Select and copy the text below.") : ""}
      </p>
      {shareFallback && (
        <textarea
          readOnly
          value={shareFallback}
          aria-label="Your shopping list as text"
          rows={8}
          ref={fallbackRef}
          onFocus={(e) => e.currentTarget.select()}
          className="no-print w-full bg-surface border border-steel/30 p-2 font-body text-sm text-chalk"
        />
      )}
      <div className="no-print flex flex-wrap items-center gap-3 min-w-0">
        <label className="font-body text-xs text-steel flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          Count
          <select value={mode} onChange={(e) => setMode(e.target.value as "featured" | "split")} className="min-h-[44px] w-full sm:w-auto max-w-full min-w-0 bg-surface border border-steel/30 px-2 text-chalk text-sm">
            <option value="featured">The option shown first each day</option>
            <option value="split">Every option, an equal share of the days</option>
          </select>
        </label>
        {hasCycling && !weekdaysKnown && (
          <label className="font-body text-xs text-steel flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            Training days a week
            <select value={trainingDays} onChange={(e) => setTrainingDays(Number(e.target.value))} className="min-h-[44px] max-w-full bg-surface border border-steel/30 px-2 text-chalk text-sm">
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
        {hasCycling && weekdaysKnown && (
          <p className="font-body text-xs text-steel">
            Training days from {your} program: {[...trainingWeekdays!].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((w) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][w]).join(", ")}. Each day counts {your} meals for that kind of day.
          </p>
        )}
      </div>

      {shownDays.length === 0 ? (
        <p className="font-body text-sm text-steel border border-steel/20 p-4">Pick at least one day to see the list.</p>
      ) : (
        <>
          {toBuy.length === 0 && list.itemCount > 0 && <p className="font-body text-sm text-chalk border border-steel/20 p-4">Everything is in the cart.</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {toBuy.map((a) => (
              <section key={a.key} aria-labelledby={`${uid}-aisle-${a.key}`} className="border border-steel/20 px-3 pt-2 pb-1">
                <h4 id={`${uid}-aisle-${a.key}`} className="font-display uppercase text-xs tracking-wide text-steel mb-1">
                  {a.label}
                </h4>
                <ul>{a.items.map(row)}</ul>
              </section>
            ))}
          </div>
          {list.staples.length > 0 && (
            <section aria-labelledby={`${uid}-staples`} className="border border-steel/20 px-3 pt-2 pb-1">
              <h4 id={`${uid}-staples`} className="font-display uppercase text-xs tracking-wide text-steel">
                Check you have these
              </h4>
              <p className="font-body text-xs text-steel mb-1">Used in {your} meals. Not counted in the list.</p>
              <ul className="flex flex-wrap gap-x-4">
                {list.staples
                  .filter((s) => !(hideChecked && inCart.has(stapleId(s))))
                  .map((s) => {
                    const got = inCart.has(stapleId(s));
                    return (
                      <li key={s}>
                        <label className="flex items-center gap-2 min-h-[44px] cursor-pointer font-body text-sm">
                          <input type="checkbox" checked={got} onChange={() => toggle(stapleId(s))} className="w-5 h-5 accent-rust" />
                          <span className={got ? "text-steel line-through" : "text-chalk"}>{s}</span>
                          <span className="sr-only">{got ? `, ${you} have it` : ""}</span>
                        </label>
                      </li>
                    );
                  })}
              </ul>
            </section>
          )}
          {!hideChecked && cart.length > 0 && (
            <section aria-labelledby={`${uid}-cart`} className="border border-steel/20 px-3 pt-2 pb-1">
              <h4 id={`${uid}-cart`} className="font-display uppercase text-xs tracking-wide text-steel mb-1">
                In cart · {cart.length}
              </h4>
              <ul>{cart.map(row)}</ul>
            </section>
          )}
          {list.aisles.some((a) => a.items.some((i) => i.noAmount)) && (
            <p className="font-body text-xs text-steel">
              &ldquo;Amount not saved&rdquo; means the plan kept no amount for that food. {audience === "client" ? "Check the meal, or ask your coach how much." : "Check the plan for how much."}
            </p>
          )}
        </>
      )}
    </div>
  );
}

