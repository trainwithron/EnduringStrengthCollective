import Link from "next/link";

// While a client moves a session, a different day is one tap away, right under "Pick a new time for your ... session" (Ron, Nov 30: a client could not find how to move a session to
// another day; the only way was a small "Back to calendar" link). Every link keeps the move going. No "Previous day" before today (nothing there can be picked).
export function RescheduleDayNav({ prevHref, nextHref, monthHref }: { prevHref: string | null; nextHref: string; monthHref: string }) {
  const pill = "min-h-11 inline-flex items-center justify-center px-3 rounded-token-pill bg-surface font-body text-[13px] font-medium text-chalk active:text-rust-ink";
  return (
    <nav aria-label="Pick a different day" className="mt-3 flex flex-wrap items-center gap-2" data-reschedule-day-nav>
      {prevHref && (
        <Link href={prevHref} className={pill} aria-label="Previous day">
          &larr; Day before
        </Link>
      )}
      <Link href={monthHref} className={`${pill} text-rust-ink`}>
        Pick a different day
      </Link>
      <Link href={nextHref} className={pill} aria-label="Next day">
        Next day &rarr;
      </Link>
    </nav>
  );
}
