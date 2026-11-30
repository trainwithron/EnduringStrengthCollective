"use client";

import { CoachSpotHub } from "@/components/coach/mobile/coach-spot-hub";
import { PhoneBackButton } from "@/components/shared/phone-back";

// The frame a coach sees while logging a workout FOR a client on the phone: ONE slim line ("Coach mode" on the left, "Logging for [Name]" on the right) so the workout gets the height. The Spotlight button
// sits in the middle of it, and the way back to the coach's Home is inside that button (its first entry), so the bar needs no Home button.
// It also hosts the phone back arrow (Nov 30, review of 6c03f5bf): the root bar then stays hidden, so there is one notch gap, not two, and nothing covers this bar when scrolled.
// The arrow keeps its 44px target and overhangs the slim bar a little; on the workout logger (its own guarded Back) it draws nothing.
export function CoachModeBar({ groupId, clientName, homeHref }: { groupId: string; clientName: string; homeHref: string }) {
  return (
    <>
      <div data-testid="coach-mode-bar" data-phone-back-host className="sticky top-0 z-30 h-8 bg-rust text-graphite flex items-center justify-between gap-2 px-3 box-content pt-[env(safe-area-inset-top)]">
        <PhoneBackButton onAccent className="-my-1.5 -mr-2" />
        <span className="font-body text-xs font-semibold uppercase tracking-wide w-[calc(50%-24px)] truncate">Coach mode</span>
        <span className="font-body text-xs w-[calc(50%-24px)] truncate text-right">Logging for {clientName}</span>
      </div>
      <CoachSpotHub groupId={groupId} homeHref={homeHref} compact />
    </>
  );
}
