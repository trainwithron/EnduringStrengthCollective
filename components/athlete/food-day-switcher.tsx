import Link from "next/link";
import { foodDayHref, foodDaySwitcher } from "@/lib/food-day";

// "‹ Yesterday · Today · Tomorrow ›" at the top of Today's food (Ron, Oct 20). Plain text links, 44 px tall; the day goes in the address, so the same section re-renders for it.
// Up to a week back and a week ahead; past that edge the arrow is not shown. The middle is the day shown; when it is not today, tapping it goes back to today.
// `query` is kept on every link (the Week view keeps "view=week" as the arrows move the day).
export function FoodDaySwitcher({ groupId, shownKey, todayKey, query = "" }: { groupId: string; shownKey: string; todayKey: string; query?: string }) {
  const s = foodDaySwitcher(shownKey, todayKey);
  const href = (key: string) => {
    const base = foodDayHref(groupId, key, todayKey);
    return query ? `${base}${base.includes("?") ? "&" : "?"}${query}` : base;
  };
  const link = "min-h-[44px] px-2 inline-flex items-center font-body text-sm text-steel active:text-rust-ink";
  return (
    <nav aria-label="Day" className="flex items-center justify-between gap-2 mb-2" data-testid="food-day-switcher">
      {s.prev ? (
        <Link href={href(s.prev.key)} scroll={false} className={link} aria-label={`Show ${s.prev.label}`}>
          ‹ {s.prev.label}
        </Link>
      ) : (
        <span className="min-w-[44px]" aria-hidden="true" />
      )}
      {s.isToday ? (
        <span className="min-h-[44px] px-2 inline-flex items-center font-body text-sm font-medium text-chalk" aria-current="date">
          {s.current}
        </span>
      ) : (
        <Link href={href(todayKey)} scroll={false} className="min-h-[44px] px-2 inline-flex items-center font-body text-sm font-medium text-chalk" aria-label={`${s.current}: back to today`}>
          {s.current}
        </Link>
      )}
      {s.next ? (
        <Link href={href(s.next.key)} scroll={false} className={link} aria-label={`Show ${s.next.label}`}>
          {s.next.label} ›
        </Link>
      ) : (
        <span className="min-w-[44px]" aria-hidden="true" />
      )}
    </nav>
  );
}
