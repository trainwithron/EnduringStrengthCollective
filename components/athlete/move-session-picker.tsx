"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RescheduleSlotButton } from "@/components/athlete/reschedule-slot-button";
import { dayForMonth, type MoveChoices } from "@/lib/move-picker";

// Moving a session: Month, Day, Time, then one button (Ron, Nov 30: "a December drop down, and then the day drop down, and then the time drop down"). Native dropdowns (the iPhone's
// own wheel), 44px high. The Day list holds only days with a time this client can move to; picking a month or a day opens that day (Month opens its first open day), so the Time list
// is that day's open times and starts again at the first one. The button is the same as before: "Ask to move here" when the coach confirms, "Move here" (with its confirm) otherwise.
export function MoveSessionPicker({
  choices,
  dateKey,
  times,
  bookingId,
  requestOnly,
  dayBase,
}: {
  choices: MoveChoices;
  // the day this page is (always one of choices.days)
  dateKey: string;
  // this day's open times
  times: { startAt: string; endAt: string; label: string }[];
  bookingId: string;
  requestOnly: boolean;
  // where the day pages are ("/groups/g/calendar"); a day is `${dayBase}/${dateKey}`, and the move is kept
  dayBase: string;
}) {
  const router = useRouter();
  const dayHref = (key: string) => `${dayBase}/${key}?reschedule=${encodeURIComponent(bookingId)}`;
  const [startAt, setStartAt] = useState(times[0]?.startAt ?? "");
  const picked = times.find((t) => t.startAt === startAt) ?? times[0] ?? null;
  const select = "h-11 w-full bg-surface border border-steel/30 text-chalk px-2 font-body text-base sm:text-sm";
  const label = "flex flex-col gap-1 font-body text-xs text-steel min-w-0";

  // Two rows so every choice shows in full on a 320px phone: Month (as wide as "Jan 2027") and Day (the rest) first, then Time and the button.
  return (
    <div className="mt-3 grid gap-2" data-move-picker>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
        <label className={label}>
          Month
          <select
            className={select}
            value={dateKey.slice(0, 7)}
            onChange={(e) => {
              const first = dayForMonth(choices, e.target.value);
              if (first) router.push(dayHref(first));
            }}
          >
            {choices.months.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Day
          <select className={select} value={dateKey} onChange={(e) => router.push(dayHref(e.target.value))}>
            {choices.days
              .filter((d) => d.month === dateKey.slice(0, 7))
              .map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="flex items-end gap-2">
        <label className={`${label} flex-1`}>
          Time
          <select className={select} value={picked?.startAt ?? ""} onChange={(e) => setStartAt(e.target.value)}>
            {times.map((t) => (
              <option key={t.startAt} value={t.startAt}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {picked && (
          // keyed by the time, so a new choice starts a fresh button (no "Sent" or error left over from the last one)
          <RescheduleSlotButton key={picked.startAt} requestOnly={requestOnly} bookingId={bookingId} startAt={picked.startAt} endAt={picked.endAt} />
        )}
      </div>
    </div>
  );
}
