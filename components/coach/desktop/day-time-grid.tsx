"use client";

import { CancelSessionDialog, type CancelTarget } from "@/components/coach/session-cancel-dialog";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { createBrowserClient } from "@/lib/supabase/client";
import { resolveBlockedRangesForDate, type AvailabilityWindow } from "@/lib/booking-slots";
import { DEFAULT_COACH_TIMEZONE, zonedTimeToUtc } from "@/lib/timezone";
import { notifyBookingConfirmed } from "@/lib/notify-booking-confirmed";
import { mirrorGoogleCalendarEvent } from "@/lib/mirror-google-calendar-event";
import { SeriesScheduleForm } from "@/components/coach/series-schedule-form";
import { formatInTimezone } from "@/lib/format-in-timezone";
import {
  assignLanes,
  clockLabel,
  clockLabel12,
  gridRange,
  isHardClash,
  minuteFromOffset,
  minutesOfDayInZone,
  offsetFromMinute,
  parseClockMinutes,
  placementProblem,
  clashText,
  PLACEMENT_TEXT,
  PX_PER_MINUTE,
  SNAP_CHOICES,
  type SnapMinutes,
} from "@/lib/day-time-grid";
import { typeMismatchWarning, type TypeLite } from "@/lib/session-type-default";
import { addPending, removePending } from "@/lib/pending-booking-notices";
import { CLIENT_DRAG_MIME, type DraggedClient } from "./draggable-client-name";
import { useSessionMenu } from "@/components/coach/session-menu";
import type { CalendarEventEntry } from "./calendar-grid";
import { canDragSession, dragTargetMinute, isDrag, moveBody, moveQuestion } from "@/lib/session-drag";

const UNDO_SECONDS = 8;
// How tall a calendar event is drawn: it has a start time but no end.
const EVENT_MINUTES = 30;
// Space above the first hour so its label (centred on the hour line) is not clipped at the top of the scroller.
const GRID_HEADROOM_PX = 12;

type WindowWithType = AvailabilityWindow & { sessionTypeId?: string | null };

// The expanded day: a time axis the coach drops a client onto (or taps, on a touch screen). Shows the open hours, the sessions already booked, the gap around
// them and any time off; a drop or tap picks a start (5 or 15 minute steps), a small confirm asks whether it repeats weekly, and the booking is made with the
// same book_session path every other booking uses. A booking can be undone for a few seconds, and the client is only told once that time has passed.
export function DayTimeGrid({
  date,
  groupId,
  client,
  bookings,
  events,
  availabilityWindows,
  blockedRanges,
  bufferMinutes = 0,
  timezone = DEFAULT_COACH_TIMEZONE,
  sessionTypes = [],
  defaultTypeId = null,
  dayHref,
  onClientDrop,
  onClearClient,
  onChanged,
  onClose,
}: {
  date: Date;
  groupId: string;
  client: DraggedClient | null;
  bookings: { time: string; name: string; startMs?: number; endMs?: number; bookingId?: string; seriesId?: string | null }[];
  events: CalendarEventEntry[];
  availabilityWindows: WindowWithType[];
  blockedRanges?: {
    kind: "one_off" | "recurring";
    startAt: string | null;
    endAt: string | null;
    weekday: number | null;
    startTime: string | null;
    endTime: string | null;
  }[];
  bufferMinutes?: number;
  timezone?: string;
  sessionTypes?: TypeLite[];
  // The picked client's usual session type (from their last typed session, or their tier).
  defaultTypeId?: string | null;
  dayHref: string;
  onClientDrop: (c: DraggedClient) => void;
  // puts the picked client down (a drag of a session starts another job)
  onClearClient?: () => void;
  onChanged: () => void;
  onClose: () => void;
}) {
  const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const nextDay = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  const nextKey = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, "0")}-${String(nextDay.getDate()).padStart(2, "0")}`;
  const dayEndMs = zonedTimeToUtc(nextKey, "00:00", timezone).getTime();
  const wall = (d: Date) => (d.getTime() >= dayEndMs ? 24 * 60 : minutesOfDayInZone(d, timezone));

  const dayWindows = availabilityWindows.filter((w) => w.weekday === date.getDay());
  const sessionLengthDefault = (() => {
    const w = dayWindows[0];
    if (!w) return 60;
    return w.sessionMinutes && w.sessionMinutes > 0 ? w.sessionMinutes : w.slotDurationMinutes;
  })();

  const [step, setStep] = useState<SnapMinutes>(15);
  const [length, setLength] = useState(String(sessionLengthDefault));
  const [hoverMin, setHoverMin] = useState<number | null>(null);
  const [pendingMin, setPendingMin] = useState<number | null>(null);
  const [typeId, setTypeId] = useState<string>(defaultTypeId ?? "");
  const [repeating, setRepeating] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [balance, setBalance] = useState(client?.balance ?? 0);
  const [adjusting, setAdjusting] = useState(false);
  const [typedTime, setTypedTime] = useState("");
  const [booked, setBooked] = useState<{ bookingId: string; label: string; secondsLeft: number } | null>(null);
  const undoing = useRef(false);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  // The timer that announces the booking once the undo time has run out; Undo cancels it.
  const flushTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useRef<{ athleteId: string; groupId: string; startIso: string; bookingId: string; timer: ReturnType<typeof setInterval> } | null>(null);

  // A different client picked: their usual type. The time just chosen is only forgotten when one client is swapped for ANOTHER: a client dropped on a time
  // while none was picked becomes the picked client, and that time must stay.
  const previousClientId = useRef<string | null>(client?.athleteId ?? null);
  useEffect(() => {
    setTypeId(defaultTypeId ?? "");
    const now = client?.athleteId ?? null;
    if (previousClientId.current && previousClientId.current !== now) {
      setPendingMin(null);
      setRepeating(false);
    }
    previousClientId.current = now;
    setError(null);
  }, [client?.athleteId, defaultTypeId]);

  const lengthNumber = Number(length);
  const lengthOk = Number.isInteger(lengthNumber) && lengthNumber >= 5 && lengthNumber <= 480;
  const lengthMin = lengthOk ? lengthNumber : sessionLengthDefault;

  const windowSpans = dayWindows.map((w) => ({ startMin: parseClockMinutes(w.startTime), endMin: parseClockMinutes(w.endTime), typeId: w.sessionTypeId ?? null }));
  const blockedSpans = useMemo(
    () =>
      resolveBlockedRangesForDate(date, blockedRanges ?? [], timezone).map((b) => ({
        startMin: b.start.getTime() <= zonedTimeToUtc(dateKey, "00:00", timezone).getTime() ? 0 : minutesOfDayInZone(b.start, timezone),
        endMin: wall(b.end),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [date, blockedRanges, timezone]
  );
  const sessionSpans = bookings
    .filter((b) => b.startMs != null)
    .map((b) => {
      const start = new Date(b.startMs!);
      const startMin = minutesOfDayInZone(start, timezone);
      const endMin = b.endMs != null ? wall(new Date(b.endMs)) : startMin + sessionLengthDefault;
      return { kind: "session" as const, startMin, endMin: Math.max(endMin, startMin + 5), name: b.name, time: b.time, bookingId: b.bookingId, seriesId: b.seriesId ?? null, startMs: b.startMs! };
    });
  // The coach's own calendar events that have a time (a consult, a call; Ron, Nov 19: "needs to show up on my calendar ... i almost missed it"): drawn at their time,
  // beside any session at the same time, 30 minutes tall. Never clickable, so they never get in the way of booking; remove one from "Also on this day" below.
  const eventSpans = events
    .filter((e) => e.clock)
    .map((e) => {
      const startMin = parseClockMinutes(e.clock!);
      return { kind: "event" as const, id: e.id, startMin, endMin: Math.min(24 * 60, startMin + EVENT_MINUTES), title: e.title, time: e.time ?? clockLabel12(startMin), suggestion: e.type === "suggestion" };
    });

  const range = gridRange([...windowSpans, ...blockedSpans, ...sessionSpans, ...eventSpans]);
  const trackHeight = (range.endMin - range.startMin) * PX_PER_MINUTE;
  const hours: number[] = [];
  for (let m = range.startMin; m < range.endMin; m += 60) hours.push(m);
  const lanes = assignLanes<(typeof sessionSpans)[number] | (typeof eventSpans)[number]>([...sessionSpans, ...eventSpans]);
  const firstBusyMin = Math.min(...[...windowSpans, ...sessionSpans, ...eventSpans].map((s) => s.startMin), Number.POSITIVE_INFINITY);
  const dayKeyForScroll = dateKey;
  useEffect(() => {
    // Opens on the day's first open hour or session instead of always at the top of the axis.
    const el = scrollerRef.current;
    if (!el || !Number.isFinite(firstBusyMin)) return;
    el.scrollTop = Math.max(0, offsetFromMinute(firstBusyMin, range) + GRID_HEADROOM_PX - 24);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayKeyForScroll]);

  const dateLabel = date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  const activeStart = pendingMin ?? hoverMin;
  const problem =
    activeStart != null
      ? placementProblem({ startMin: activeStart, endMin: activeStart + lengthMin, sessions: sessionSpans, windows: windowSpans, blocked: blockedSpans, bufferMin: bufferMinutes })
      : null;
  const windowHere = activeStart != null ? windowSpans.find((w) => activeStart >= w.startMin && activeStart < w.endMin) : undefined;
  const mismatch = typeMismatchWarning({ windowTypeId: windowHere?.typeId, chosenTypeId: typeId || null, types: sessionTypes });
  const ghostClass = problem === "taken" ? "border-rust bg-rust/25" : problem ? "border-yellow-500 bg-yellow-500/15" : "border-positive bg-positive/20";

  function startOffset(e: { clientY: number; currentTarget: HTMLElement }): number {
    return e.clientY - e.currentTarget.getBoundingClientRect().top;
  }

  function pick(minute: number) {
    setError(null);
    setRepeating(false);
    setPendingMin(minute);
  }

  // ---- drag a session to another time (a computer only; Ron, Nov 30) ----
  // While dragging, a ghost at the snapped time and the session itself faint; on drop, one question, and the move goes through the same route as the menu's Reschedule
  // (its clash, notice and late-change rules, the client told). A refusal shows that route's own message and the session stays where it was.
  const [dragging, setDragging] = useState<{ bookingId: string; name: string; fromMin: number; toMin: number; lengthMin: number } | null>(null);
  const [moveAsk, setMoveAsk] = useState<{ bookingId: string; name: string; fromMin: number; toMin: number; lengthMin: number; busy: boolean; error: string | null } | null>(null);
  const weekdayShort = date.toLocaleDateString("en-US", { weekday: "short" });
  const dragProblem = dragging
    ? placementProblem({ startMin: dragging.toMin, endMin: dragging.toMin + dragging.lengthMin, sessions: sessionSpans.filter((s) => s.bookingId !== dragging.bookingId), windows: windowSpans, blocked: blockedSpans, bufferMin: bufferMinutes })
    : null;
  const dragGhostClass = dragProblem === "taken" ? "border-rust bg-rust/25" : dragProblem ? "border-yellow-500 bg-yellow-500/15" : "border-positive bg-positive/20";

  function startSessionDrag(e: React.PointerEvent<HTMLElement>, item: (typeof sessionSpans)[number]) {
    // the session menu's own press handling (a hold that opened the menu must not also click)
    sessionMenu.handlersFor({ bookingId: item.bookingId ?? "", seriesId: item.seriesId, name: item.name, startMs: item.startMs, endMs: item.startMs }).onPointerDown();
    const track = trackRef.current;
    if (!track || !item.bookingId || !canDragSession({ pointerType: e.pointerType, button: e.button, bookingId: item.bookingId, startMs: item.startMs, now: Date.now() })) return;
    const bookingId = item.bookingId;
    const itemLength = item.endMin - item.startMin;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const grabOffsetPx = y0 - track.getBoundingClientRect().top - offsetFromMinute(item.startMin, range);
    let moved = false;
    let toMin = item.startMin;
    const onMove = (ev: PointerEvent) => {
      if (!moved) {
        if (!isDrag(ev.clientX - x0, ev.clientY - y0)) return;
        moved = true;
        // the coach has moved on to another job: the picked client is put down (Ron, Nov 30)
        onClearClient?.();
        setHoverMin(null);
      }
      toMin = dragTargetMinute({ pointerOffsetPx: ev.clientY - track.getBoundingClientRect().top, grabOffsetPx, range, step, lengthMin: itemLength });
      setDragging({ bookingId, name: item.name, fromMin: item.startMin, toMin, lengthMin: itemLength });
    };
    const end = (drop: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey, true);
      if (!moved) return;
      // the click the browser sends after a drag is not a click on the session (its menu) or on the time behind it (a booking)
      const swallow = (ev: MouseEvent) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true), 0);
      setDragging(null);
      // dropped where it was: nothing to ask
      if (drop && toMin !== item.startMin) setMoveAsk({ bookingId, name: item.name, fromMin: item.startMin, toMin, lengthMin: itemLength, busy: false, error: null });
    };
    const onUp = () => end(true);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      end(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("keydown", onKey, true);
  }

  async function confirmMove() {
    if (!moveAsk || moveAsk.busy) return;
    setMoveAsk({ ...moveAsk, busy: true, error: null });
    try {
      const res = await fetch("/api/bookings/move", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(moveBody(moveAsk.bookingId, dateKey, moveAsk.toMin)) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMoveAsk({ ...moveAsk, busy: false, error: (data as { error?: string }).error ?? "That didn't move. Nothing was changed." });
        return;
      }
    } catch {
      setMoveAsk({ ...moveAsk, busy: false, error: "That didn't move. Check your connection and try again." });
      return;
    }
    setMoveAsk(null);
    onChanged();
  }
  useEffect(() => {
    if (!moveAsk) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !moveAsk?.busy) setMoveAsk(null);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [moveAsk]);

  function readDrag(e: React.DragEvent): DraggedClient | null {
    const raw = e.dataTransfer.getData(CLIENT_DRAG_MIME);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as DraggedClient;
    } catch {
      return null;
    }
  }


  // The client is told (and the calendar mirrored) once the undo time has passed, so an undone booking never sends anything.
  // It is also written down when the booking is made (lib/pending-booking-notices.ts), so a closed tab, a crash or a lost connection inside the undo time cannot
  // leave a booking the client never hears about: the next calendar page that opens sends it. A page being closed or refreshed sends it straight away.
  function sendNotifications() {
    const f = flush.current;
    if (!f) return;
    if (flushTimeout.current) {
      clearTimeout(flushTimeout.current);
      flushTimeout.current = null;
    }
    clearInterval(f.timer);
    flush.current = null;
    removePending(f.bookingId);
    notifyBookingConfirmed(f.athleteId, f.groupId, f.startIso);
    mirrorGoogleCalendarEvent(f.bookingId);
  }
  useEffect(() => {
    const onHide = () => sendNotifications();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      sendNotifications();
    };
  }, []);

  // Escape closes the Book pop-up (not while it is booking, and not while the repeat-weekly form is open: that has its own Cancel).
  useEffect(() => {
    if (pendingMin == null) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !assigning && !repeating) setPendingMin(null);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pendingMin, assigning, repeating]);

  async function book() {
    if (!client || pendingMin == null) return;
    sendNotifications();
    setAssigning(true);
    setError(null);
    const supabase = createBrowserClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setAssigning(false);
      return;
    }
    const start = zonedTimeToUtc(dateKey, clockLabel(pendingMin), timezone);
    const end = new Date(start.getTime() + lengthMin * 60000);
    const clientGroup = client.groupId ?? groupId;
    const { data: bookingId, error: bookError } = await supabase.rpc("book_session", {
      p_coach_id: userData.user.id,
      p_athlete_id: client.athleteId,
      p_group_id: clientGroup,
      p_start_at: start.toISOString(),
      p_end_at: end.toISOString(),
    });
    if (bookError || !bookingId) {
      setAssigning(false);
      setError(bookError?.message.includes("just taken") ? "That time was just taken." : "Couldn't book that time. Nothing was changed.");
      return;
    }
    // The type chip: a session booked inside a tagged hour is already tagged by the database; the coach's own choice for this one session wins.
    if (typeId) await supabase.from("bookings").update({ session_type_id: typeId }).eq("id", bookingId as string);
    setAssigning(false);
    setPendingMin(null);
    const label = `${client.fullName}, ${formatInTimezone(start, timezone, "dateTime")}`;
    setBooked({ bookingId: bookingId as string, label, secondsLeft: UNDO_SECONDS });
    const timer = setInterval(() => {
      setBooked((b) => (b && b.secondsLeft > 1 ? { ...b, secondsLeft: b.secondsLeft - 1 } : null));
      if (flush.current && flush.current.bookingId === (bookingId as string)) {
        flush.current.timer = timer;
      }
    }, 1000);
    flush.current = { athleteId: client.athleteId, groupId: clientGroup, startIso: start.toISOString(), bookingId: bookingId as string, timer };
    addPending({ bookingId: bookingId as string, coachId: userData.user.id, athleteId: client.athleteId, groupId: clientGroup, startIso: start.toISOString(), madeAt: Date.now() });
    flushTimeout.current = setTimeout(async () => {
      flushTimeout.current = null;
      if (undoing.current || flush.current?.bookingId !== (bookingId as string)) return;
      // Right before telling the client, make sure the booking is still there (it could have been cancelled from another screen in these seconds).
      const { data: still } = await createBrowserClient().from("bookings").select("status").eq("id", bookingId as string).maybeSingle();
      if (undoing.current || flush.current?.bookingId !== (bookingId as string)) return;
      if (still && (still as { status: string }).status !== "confirmed") {
        clearInterval(flush.current.timer);
        flush.current = null;
        removePending(bookingId as string);
        return;
      }
      sendNotifications();
    }, UNDO_SECONDS * 1000);
    onChanged();
  }

  async function undo() {
    const b = booked;
    // A second tap while the first is working would fail on a booking that is already gone and look like the undo failed.
    if (!b || undoing.current) return;
    undoing.current = true;
    // Pause the countdown and the announcement timer but keep the announcement: it is only dropped once the cancel has actually worked.
    if (flush.current) clearInterval(flush.current.timer);
    if (flushTimeout.current) {
      clearTimeout(flushTimeout.current);
      flushTimeout.current = null;
    }
    let cancelError: unknown = null;
    try {
      ({ error: cancelError } = await createBrowserClient().rpc("cancel_booking_and_refund_credit", { p_booking_id: b.bookingId }));
    } catch (e) {
      cancelError = e ?? new Error("cancel failed");
    } finally {
      undoing.current = false;
    }
    if (cancelError) {
      // The booking stays, so the client is told after all, and the coach is told plainly.
      setBooked(null);
      setError("That didn't undo, so the booking stays and your client has been told. Cancel it from their panel or the day page if you still want it gone.");
      sendNotifications();
      onChanged();
      return;
    }
    if (flush.current) flush.current = null;
    removePending(b.bookingId);
    setBooked(null);
    onChanged();
  }

  const [cancelTarget, setCancelTarget] = useState<CancelTarget | null>(null);
  // Right-click (or press and hold) a session for Reschedule, Duplicate and Remove (Ron, Nov 2).
  const sessionMenu = useSessionMenu(timezone, onChanged);
  const pendingLabel = pendingMin != null ? `${clockLabel12(pendingMin)} to ${clockLabel12(pendingMin + lengthMin)}` : "";

  return (
    <div className="mt-4 bg-surface border border-rust/40" role="region" aria-label={`${dateLabel}, day schedule`}>
      <div className="p-3 border-b border-steel/20 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display font-bold text-base uppercase leading-none">{dateLabel}</p>
          <p className="font-body text-xs text-steel mt-1">
            {client ? (
              <>
                Booking <span className="text-chalk">{client.fullName}</span>. Drop a name on a time, or tap a time.
              </>
            ) : (
              "Pick a client (drag a name here, or tap one in the list), then a time."
            )}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close day" className="shrink-0 text-steel">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-3 py-2 border-b border-steel/20 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-1" role="group" aria-label="Snap to">
          <span className="font-body text-xs text-steel mr-1">Snap</span>
          {SNAP_CHOICES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={step === s}
              onClick={() => setStep(s)}
              className={`h-7 px-2 border font-body text-xs ${step === s ? "bg-rust text-graphite border-rust" : "border-steel/30 text-steel"}`}
            >
              {s} min
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 font-body text-xs text-steel">
          Length
          <input
            type="number"
            min={5}
            max={480}
            step={5}
            value={length}
            onChange={(e) => setLength(e.target.value)}
            className="w-16 h-7 bg-graphite border border-steel/30 text-chalk px-1.5 font-body text-xs"
          />
          min
        </label>
        {sessionTypes.length > 0 && (
          <label className="flex items-center gap-1.5 font-body text-xs text-steel">
            Type
            <select value={typeId} onChange={(e) => setTypeId(e.target.value)} className="h-7 bg-graphite border border-steel/30 text-chalk px-1.5 font-body text-xs" aria-label="Session type for this booking">
              <option value="">No type</option>
              {sessionTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {error && <p className="px-3 py-2 font-body text-xs text-rust-ink border-b border-steel/20">{error}</p>}

      <div
        ref={scrollerRef}
        tabIndex={0}
        role="region"
        aria-label="Day hours"
        className="max-h-[min(560px,50vh)] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:outline focus-visible:outline-1 focus-visible:outline-rust"
      >
        <div className="flex" style={{ paddingTop: GRID_HEADROOM_PX, paddingBottom: GRID_HEADROOM_PX }}>
          <div className="relative w-14 shrink-0" style={{ height: trackHeight }} aria-hidden="true">
            {hours.map((m) => (
              <span key={m} className="absolute right-2 font-body text-[10px] text-steel -translate-y-1/2" style={{ top: offsetFromMinute(m, range) }}>
                {clockLabel12(m).replace(":00", "")}
              </span>
            ))}
          </div>
          <div
            ref={trackRef}
            className="relative flex-1 border-l border-steel/20 cursor-crosshair touch-pan-y"
            style={{ height: trackHeight }}
            data-testid="day-track"
            onDragOver={(e) => {
              e.preventDefault();
              setHoverMin(minuteFromOffset(startOffset(e), range, step, lengthMin));
            }}
            onDragLeave={() => setHoverMin(null)}
            onDrop={(e) => {
              e.preventDefault();
              const dropped = readDrag(e);
              const minute = minuteFromOffset(startOffset(e), range, step, lengthMin);
              setHoverMin(null);
              if (dropped) onClientDrop(dropped);
              if (dropped || client) pick(minute);
            }}
            onPointerMove={(e) => {
              if (e.pointerType === "mouse" && client) setHoverMin(minuteFromOffset(startOffset(e), range, step, lengthMin));
            }}
            onPointerLeave={() => setHoverMin(null)}
            onClick={(e) => {
              if (!client) {
                setError("Pick a client first: drag a name here, or tap one in the list.");
                return;
              }
              pick(minuteFromOffset(startOffset(e), range, step, lengthMin));
            }}
          >
            {hours.map((m) => (
              <div key={m} className="absolute left-0 right-0 border-t border-steel/10" style={{ top: offsetFromMinute(m, range) }} />
            ))}
            {windowSpans.map((w, i) => (
              <div
                key={`w${i}`}
                title={`Open ${clockLabel12(w.startMin)} to ${clockLabel12(w.endMin)}${w.typeId ? `, ${sessionTypes.find((t) => t.id === w.typeId)?.name ?? ""}` : ""}`}
                className="absolute left-0 right-0 bg-positive/10 border-y border-positive/25"
                style={{ top: offsetFromMinute(w.startMin, range), height: (w.endMin - w.startMin) * PX_PER_MINUTE }}
              >
                {w.typeId && <span className="absolute right-1 top-0.5 font-body text-[10px] text-positive/80">{sessionTypes.find((t) => t.id === w.typeId)?.name}</span>}
              </div>
            ))}
            {blockedSpans.map((b, i) => (
              <div
                key={`b${i}`}
                title="Time off"
                className="absolute left-0 right-0 border-y border-steel/40"
                style={{
                  top: offsetFromMinute(b.startMin, range),
                  height: Math.max(2, (b.endMin - b.startMin) * PX_PER_MINUTE),
                  backgroundImage: "repeating-linear-gradient(135deg, rgb(var(--steel) / 0.25) 0 4px, transparent 4px 8px)",
                }}
              >
                <span className="absolute left-1 top-0.5 font-body text-[10px] text-steel">Time off</span>
              </div>
            ))}
            {lanes.map(({ item, lane, lanes: count }, i) => {
              const top = offsetFromMinute(item.startMin, range);
              const height = Math.max(14, (item.endMin - item.startMin) * PX_PER_MINUTE);
              if (item.kind === "event") {
                return (
                  <div
                    key={`e-${item.id}`}
                    data-calendar-event
                    title={`${item.time} ${item.title}`}
                    className={`absolute pointer-events-none px-1 overflow-hidden border-l-4 ${item.suggestion ? "bg-yellow-500/20 border-yellow-500" : "bg-rust/25 border-rust"}`}
                    style={{ top, height, left: `calc(${(lane / count) * 100}% + 2px)`, width: `calc(${100 / count}% - 4px)` }}
                  >
                    <span className="font-body text-[11px] leading-tight text-chalk block truncate">
                      {item.time} {item.title}
                    </span>
                  </div>
                );
              }
              const halo = bufferMinutes * PX_PER_MINUTE;
              return (
                <div key={`s${i}`} className="absolute" style={{ top: top - halo, height: height + halo * 2, left: `${(lane / count) * 100}%`, width: `${100 / count}%` }}>
                  {bufferMinutes > 0 && <div className="absolute inset-0 border border-dashed border-blue-400/40" aria-hidden="true" />}
                  {/* While a client is picked, a session answers to its own click with its menu (Reschedule, Duplicate, Remove, Open profile) and never books the picked client over it
                  (Ron, Nov 30); it still never opens the cancel box straight away (a tap next to it is the usual way to miss a slot). Cancel on a tap is for when no client is picked. */}
                  {/* On a computer a session still to come can also be dragged to another time (Ron, Nov 30): a press that moves past a few pixels is a drag, anything less stays a click. */}
                  {item.bookingId && client ? (
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-label={`${item.name}, ${item.time}. Open the session's menu`}
                      className={`absolute left-0.5 right-0.5 bg-blue-500/35 border border-blue-400 px-1 overflow-hidden text-left cursor-pointer hover:bg-blue-500/50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-rust ${dragging?.bookingId === item.bookingId ? "opacity-40" : ""}`}
                      {...sessionMenu.handlersFor({ bookingId: item.bookingId, seriesId: item.seriesId, name: item.name, startMs: item.startMs, endMs: item.startMs + (item.endMin - item.startMin) * 60000 })}
                      onPointerDown={(e) => startSessionDrag(e, item)}
                      onClick={sessionMenu.tapOpens({ bookingId: item.bookingId, seriesId: item.seriesId, name: item.name, startMs: item.startMs, endMs: item.startMs + (item.endMin - item.startMin) * 60000 })}
                      onPointerMove={(e) => e.stopPropagation()}
                      style={{ top: halo, height, WebkitTouchCallout: "none", userSelect: "none" }}
                      data-session-picked-mode
                    >
                      <span className="font-body text-[11px] leading-tight text-chalk block truncate">
                        {item.time} {item.name}
                      </span>
                    </button>
                  ) : item.bookingId && item.startMs > Date.now() ? (
                    <button
                      type="button"
                      aria-label={`${item.name}, ${item.time}. Cancel this session`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCancelTarget({ bookingId: item.bookingId!, seriesId: item.seriesId, name: item.name, whenLabel: formatInTimezone(new Date(item.startMs), timezone, "dateTime") });
                      }}
                      className={`absolute left-0.5 right-0.5 bg-blue-500/35 border border-blue-400 px-1 overflow-hidden text-left cursor-pointer hover:bg-blue-500/50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-rust ${dragging?.bookingId === item.bookingId ? "opacity-40" : ""}`}
                      {...sessionMenu.handlersFor({ bookingId: item.bookingId, seriesId: item.seriesId, name: item.name, startMs: item.startMs, endMs: item.startMs + (item.endMin - item.startMin) * 60000 })}
                      onPointerDown={(e) => startSessionDrag(e, item)}
                      style={{ top: halo, height, WebkitTouchCallout: "none", userSelect: "none" }}
                    >
                      <span className="font-body text-[11px] leading-tight text-chalk block truncate">
                        {item.time} {item.name}
                      </span>
                    </button>
                  ) : (
                    <div
                      className="absolute left-0.5 right-0.5 bg-blue-500/35 border border-blue-400 px-1 overflow-hidden"
                      {...(item.bookingId ? sessionMenu.handlersFor({ bookingId: item.bookingId, seriesId: item.seriesId, name: item.name, startMs: item.startMs, endMs: item.startMs + (item.endMin - item.startMin) * 60000 }) : {})}
                      style={{ top: halo, height, WebkitTouchCallout: "none", userSelect: "none" }}
                    >
                      <span className="font-body text-[11px] leading-tight text-chalk block truncate">
                        {item.time} {item.name}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
            {dragging && dragging.toMin !== dragging.fromMin && (
              <div
                className={`absolute left-1 right-1 border-2 border-dashed pointer-events-none ${dragGhostClass}`}
                style={{ top: offsetFromMinute(dragging.toMin, range), height: dragging.lengthMin * PX_PER_MINUTE }}
                data-drag-ghost
              >
                <span className="font-body text-[11px] text-chalk px-1">
                  {clockLabel12(dragging.toMin)} {dragging.name}
                </span>
              </div>
            )}
            {activeStart != null && client && (
              <div
                className={`absolute left-1 right-1 border-2 pointer-events-none ${pendingMin != null ? "border-rust bg-rust/30" : ghostClass}`}
                style={{ top: offsetFromMinute(activeStart, range), height: lengthMin * PX_PER_MINUTE }}
              >
                <span className="font-body text-[11px] text-chalk px-1">
                  {clockLabel12(activeStart)} to {clockLabel12(activeStart + lengthMin)}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {(problem || mismatch) && activeStart != null && client && pendingMin == null && (
        <div className="px-3 pt-2 space-y-0.5">
          {problem && <p className="font-body text-xs text-steel">{PLACEMENT_TEXT[problem]}</p>}
          {mismatch && <p className="font-body text-xs text-steel">{mismatch}</p>}
        </div>
      )}

      {/* A session dropped at another time: one question before anything changes (Ron, Nov 30). Move sends it through the Reschedule route; Cancel leaves it where it was. */}
      {moveAsk && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-graphite/70 sm:px-4" role="presentation" onClick={() => !moveAsk.busy && setMoveAsk(null)}>
          <div role="dialog" aria-modal="true" aria-label="Move this session" className="w-full sm:max-w-sm bg-graphite border-t sm:border border-steel/30 p-5" onClick={(e) => e.stopPropagation()} data-move-confirm>
            <p className="font-body text-base text-chalk">{moveQuestion({ name: moveAsk.name, weekday: weekdayShort, fromMin: moveAsk.fromMin, toMin: moveAsk.toMin })}</p>
            {moveAsk.error && (
              <p className="font-body text-sm text-rust-ink mt-2" role="alert">
                {moveAsk.error}
              </p>
            )}
            <div className="mt-4 flex gap-2">
              <button type="button" disabled={moveAsk.busy} onClick={() => void confirmMove()} className="min-h-11 bg-rust text-graphite font-display font-bold uppercase tracking-wide px-4 py-2 disabled:opacity-40">
                {moveAsk.busy ? "Moving…" : "Move"}
              </button>
              <button type="button" disabled={moveAsk.busy} onClick={() => setMoveAsk(null)} className="min-h-11 font-body text-sm text-steel px-3">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* The moment a time is picked, a pop-up right there says exactly what will happen and has the Book button (a bottom sheet on a phone). It books ONE session and changes nothing else. It is green, so it is never mistaken for the red cancel dialog. */}
      {pendingMin != null && client && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-graphite/70 sm:px-4" role="presentation" onClick={() => !assigning && !repeating && setPendingMin(null)}>
          <div
            ref={confirmRef}
            role="dialog"
            aria-modal="true"
            aria-label="Book this session"
            className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-surface border-t-4 sm:border-t border-positive sm:border-positive/60 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] rounded-t-2xl sm:rounded-none"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="font-display font-bold uppercase text-sm tracking-wide text-positive">Book this session</p>
            <p className="font-display font-bold text-lg leading-tight text-chalk mt-2">
              Book {client.fullName}, {dateLabel}, {pendingLabel}
            </p>
            {!repeating && <p className="font-body text-xs text-steel mt-1">This books one session. Nothing else on the calendar is changed.</p>}
            {(problem || mismatch) && (
              <div className="mt-2 space-y-0.5">
                {problem && pendingMin != null && <p className="font-body text-xs text-rust-ink">{clashText({ problem, startMin: pendingMin, endMin: pendingMin + lengthMin, sessions: sessionSpans, bufferMin: bufferMinutes, clientName: client.fullName })}</p>}
                {mismatch && <p className="font-body text-xs text-steel">{mismatch}</p>}
              </div>
            )}
            {error && (
              <p className="font-body text-xs text-rust-ink mt-2" role="alert">
                {error}
              </p>
            )}
            {repeating ? (
              <div className="mt-3">
                <SeriesScheduleForm
                  groupId={client.groupId ?? groupId}
                  athleteId={client.athleteId}
                  athleteName={client.fullName}
                  timezone={timezone}
                  initialStartIso={zonedTimeToUtc(dateKey, clockLabel(pendingMin), timezone).toISOString()}
                  defaultDurationMinutes={lengthMin}
                  onCancel={() => {
                    setRepeating(false);
                    setPendingMin(null);
                    onChanged();
                  }}
                />
              </div>
            ) : (
              <>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <label className="flex items-center gap-1.5 font-body text-xs text-steel">
                    Time
                    <input
                      type="time"
                      step={300}
                      value={clockLabel(pendingMin)}
                      onChange={(e) => {
                        if (/^\d{2}:\d{2}$/.test(e.target.value)) setPendingMin(parseClockMinutes(e.target.value));
                      }}
                      className="h-9 bg-graphite border border-steel/30 text-chalk px-2 font-body text-sm"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 font-body text-xs text-steel">
                    Length
                    <input type="number" min={5} max={480} step={5} value={length} onChange={(e) => setLength(e.target.value)} className="w-16 h-9 bg-graphite border border-steel/30 text-chalk px-2 font-body text-sm" />
                    min
                  </label>
                  {sessionTypes.length > 0 && (
                    <label className="flex items-center gap-1.5 font-body text-xs text-steel">
                      Type
                      <select value={typeId} onChange={(e) => setTypeId(e.target.value)} className="h-9 bg-graphite border border-steel/30 text-chalk px-2 font-body text-sm" aria-label="Session type for this booking">
                        <option value="">No type</option>
                        {sessionTypes.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-2">
                  <button type="button" disabled={assigning || !lengthOk || isHardClash(problem)} onClick={book} className="min-h-12 bg-positive text-graphite font-display font-bold uppercase tracking-wide px-5 py-2 disabled:opacity-40">
                    {assigning ? "Booking…" : "Book"}
                  </button>
                  <button type="button" disabled={assigning} onClick={() => setRepeating(true)} className="min-h-12 border border-steel/40 text-chalk font-body text-sm px-4 py-2 disabled:opacity-40">
                    Repeat weekly…
                  </button>
                  <button type="button" onClick={() => setPendingMin(null)} className="min-h-12 font-body text-sm text-steel sm:ml-auto">
                    Not now
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {cancelTarget && <CancelSessionDialog target={cancelTarget} onClose={() => setCancelTarget(null)} onDone={onChanged} />}
      {sessionMenu.node}

      {booked && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md px-3 py-2 border border-positive/60 bg-surface shadow-lg flex flex-wrap items-center gap-3" role="status">
          <span className="font-body text-sm text-chalk">Booked {booked.label}.</span>
          <button type="button" onClick={undo} className="font-body text-sm text-rust-ink underline underline-offset-2">
            Undo ({booked.secondsLeft}s)
          </button>
          <span className="font-body text-xs text-steel">They are told when this runs out.</span>
        </div>
      )}

      <div className="px-3 py-2 border-t border-steel/20 flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-1.5 font-body text-xs text-steel">
          Or type a time
          <input
            type="time"
            step={300}
            value={typedTime}
            onChange={(e) => {
              setTypedTime(e.target.value);
              if (client && /^\d{2}:\d{2}$/.test(e.target.value)) pick(parseClockMinutes(e.target.value));
            }}
            className="h-7 bg-graphite border border-steel/30 text-chalk px-1.5 font-body text-xs"
          />
        </label>
        <Link href={dayHref} className="font-body text-xs text-rust-ink underline underline-offset-2 ml-auto">
          Open day page &rarr;
        </Link>
      </div>
    </div>
  );
}
