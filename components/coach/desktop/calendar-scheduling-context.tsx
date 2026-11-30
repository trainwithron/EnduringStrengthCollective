"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { DraggedClient } from "./draggable-client-name";
import { hrefWithoutClient, nextPick } from "@/lib/calendar-pick";

// The client the coach has picked on the calendar page (by tapping a name, or by dropping one on a day): the rail and the grid sit in different columns, so
// they share it here. On a touch screen this is the whole interaction: tap a client, tap a day, tap a time.
// clear(): puts the pick down AND takes ?client= off the address (the page reads the pick from it on load, and day links carry it); choose(): the same client again puts it down
// (Ron, Nov 30: a picked client was "constantly highlighted").
interface CalendarScheduling {
  client: DraggedClient | null;
  setClient: (c: DraggedClient | null) => void;
  clear: () => void;
  choose: (c: DraggedClient) => void;
}

const Ctx = createContext<CalendarScheduling>({ client: null, setClient: () => {}, clear: () => {}, choose: () => {} });

export function CalendarSchedulingProvider({ initialClient, children }: { initialClient?: DraggedClient | null; children: React.ReactNode }) {
  const router = useRouter();
  const [client, setClient] = useState<DraggedClient | null>(initialClient ?? null);
  const clear = useCallback(() => {
    setClient(null);
    const next = typeof window === "undefined" ? null : hrefWithoutClient(window.location.href);
    if (next) router.replace(next, { scroll: false });
  }, [router]);
  const choose = useCallback(
    (c: DraggedClient) => {
      if (nextPick(client, c) === null) clear();
      else setClient(c);
    },
    [client, clear]
  );
  const value = useMemo(() => ({ client, setClient, clear, choose }), [client, clear, choose]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCalendarScheduling(): CalendarScheduling {
  return useContext(Ctx);
}
