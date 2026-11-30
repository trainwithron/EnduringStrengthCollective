"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { useCalendarScheduling } from "./calendar-scheduling-context";
import { escapeClearsPick } from "@/lib/calendar-pick";

// While a client is picked for booking: one chip at the top of the calendar that says so, with an X to put the pick down; Escape does the same (Ron, Nov 30). Nothing when no one is picked.
export function PickedClientChip() {
  const { client, clear } = useCalendarScheduling();

  useEffect(() => {
    if (!client) return;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
      // an open Book pop-up, session menu or dialog takes Escape first (it closes itself)
      const overlayOpen = !!document.querySelector('[role="dialog"], [role="menu"], [aria-modal="true"]');
      if (escapeClearsPick({ key: e.key, defaultPrevented: e.defaultPrevented, typing, overlayOpen })) clear();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [client, clear]);

  if (!client) return null;
  return (
    <div className="mb-3 inline-flex max-w-full items-center gap-1 border border-rust/60 bg-rust/10 pl-3 font-body text-sm text-chalk" data-picked-client-chip>
      <span className="truncate">
        Booking for <span className="font-medium">{client.fullName}</span>
      </span>
      <button type="button" onClick={clear} aria-label={`Stop booking for ${client.fullName}`} className="shrink-0 min-h-9 min-w-9 inline-flex items-center justify-center text-steel hover:text-chalk active:text-rust-ink">
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}
