"use client";

import { useRef } from "react";
import { useSessionMenu } from "@/components/coach/session-menu";
import { useSessionDrag } from "./use-session-drag";
import { endOnDay } from "@/lib/session-drag";
import { isHardClash, placementProblem } from "@/lib/day-time-grid";
import { DEFAULT_COACH_TIMEZONE } from "@/lib/timezone";

// Real hour-by-hour visual overview of one day — availability windows as
// shaded bands, confirmed bookings and custom events positioned by their
// actual time and (for bookings) duration. Read-only: this is the "see my
// whole day at a glance" view. Tapping an empty spot on it hands that exact time (snapped to 5 minutes) to onPickTime, which opens the add sheet; the flat slot
// list below it still has the Book/Cancel/Assign controls for sessions already on the day.
const PX_PER_MIN = 1;
// Room above the first hour and below the last, so the first label (centered on its line, half above it) is not cut by the grid's top border.
const GRID_EDGE_PX = 12;
const PAD_MINUTES = 60;
const DEFAULT_START_MIN = 6 * 60; // 6:00 AM
const DEFAULT_END_MIN = 21 * 60; // 9:00 PM

export interface GridWindow {
  startTime: string; // "HH:MM:SS"
  endTime: string;
}

export interface GridBooking {
  id: string;
  start: Date;
  end: Date;
  label: string;
  // The weekly schedule it belongs to, for Remove on the session menu (which asks "only this one or every later one").
  seriesId?: string | null;
  // the client and their space: the menu then also offers Open profile and Log their workout
  athleteId?: string | null;
  groupId?: string | null;
}

export interface GridBlocked {
  id: string;
  start: Date;
  end: Date;
  label: string;
}

// A session the client cancelled (Ron, Nov 21): drawn dimmed and struck through at its time, under everything else, and never in the way: a tap goes through it to the time
// (which is open again).
export interface GridCanceled {
  id: string;
  start: Date;
  end: Date;
  label: string; // "Hewan · Client canceled · Charged"
}

export interface GridEvent {
  id: string;
  time: string | null; // "HH:MM:SS", null = no specific time (not shown on the grid)
  title: string;
}

function timeStrToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

// Minutes since midnight on the COACH's clock. Without a zone this reads the server's (UTC), which would put every session hours
// away from the availability bands that are written in the coach's own wall-clock times.
function dateToMinutes(d: Date, timeZone?: string): number {
  if (!timeZone) return d.getHours() * 60 + d.getMinutes();
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

function formatMinutes(min: number): string {
  const h24 = Math.floor(min / 60);
  const m = min % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12} ${period}` : `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

// "HH:MM" to the grid's own minutes, and back.
export function minutesToTimeInput(min: number): string {
  const m = Math.max(0, Math.min(24 * 60 - 1, min));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

// The minute a tap landed on, snapped to the nearest 15 (like Google Calendar).
export function snapTapToMinutes(offsetPx: number, rangeStart: number): number {
  return Math.round((rangeStart + offsetPx / PX_PER_MIN) / 15) * 15;
}

// Where a block sits: its top edge ON the line of its start time and its bottom at start + length (a 6:00 session of 55 minutes ends at 6:55, drawn 55/60 of the hour), one pixel per minute from the
// grid's first hour. A block shorter than 18 minutes is drawn 18 tall so its label stays readable.
export function blockBox(startMinutes: number, endMinutes: number, rangeStart: number): { top: number; height: number } {
  return { top: (startMinutes - rangeStart) * PX_PER_MIN, height: Math.max(18, (endMinutes - startMinutes) * PX_PER_MIN) };
}

export function DayHourGrid({
  windows,
  bookings,
  events,
  blocked = [],
  canceled = [],
  timeZone,
  onPickTime,
  dateKey,
  onMoved,
  bufferMinutes = 0,
}: {
  windows: GridWindow[];
  bookings: GridBooking[];
  events: GridEvent[];
  blocked?: GridBlocked[];
  canceled?: GridCanceled[];
  timeZone?: string;
  onPickTime?: (time: string) => void;
  // the day ("YYYY-MM-DD", the coach's clock) and a redraw: with both, a session still to come can be dragged to another time on a computer (Ron, Nov 30), as on the calendar's own day grid
  dateKey?: string;
  onMoved?: () => void;
  // the coach's gap between sessions (their booking policy): a drop inside it is refused, so its ghost is red
  bufferMinutes?: number;
}) {
  const timedEvents = events.filter((e): e is GridEvent & { time: string } => e.time != null);
  // Right-click (or press and hold) a session for Reschedule, Duplicate and Remove (Ron, Nov 2).
  const sessionMenu = useSessionMenu(timeZone ?? DEFAULT_COACH_TIMEZONE);

  // A span on this day's axis: an end at the next midnight (a session ending at 12:00 AM) is the day's end (1440), never 0 (review of 6b62d526).
  const span = (b: { start: Date; end: Date }) => {
    const startMin = dateToMinutes(b.start, timeZone);
    return { startMin, endMin: endOnDay(startMin, dateToMinutes(b.end, timeZone), b.start.getTime(), b.end.getTime()) };
  };
  const allMinutes = [
    ...windows.flatMap((w) => [timeStrToMinutes(w.startTime), timeStrToMinutes(w.endTime)]),
    ...bookings.flatMap((b) => [span(b).startMin, span(b).endMin]),
    ...timedEvents.map((e) => timeStrToMinutes(e.time)),
    ...blocked.flatMap((b) => [span(b).startMin, span(b).endMin]),
    ...canceled.flatMap((b) => [span(b).startMin, span(b).endMin]),
  ];

  const rangeStart =
    allMinutes.length > 0
      ? Math.max(0, Math.floor((Math.min(...allMinutes) - PAD_MINUTES) / 60) * 60)
      : DEFAULT_START_MIN;
  const rangeEnd =
    allMinutes.length > 0
      ? Math.min(24 * 60, Math.ceil((Math.max(...allMinutes) + PAD_MINUTES) / 60) * 60)
      : DEFAULT_END_MIN;

  const totalMinutes = Math.max(60, rangeEnd - rangeStart);
  const gridHeight = totalMinutes * PX_PER_MIN;

  const hourMarks: number[] = [];
  for (let h = Math.ceil(rangeStart / 60); h <= Math.floor(rangeEnd / 60); h++) {
    hourMarks.push(h * 60);
  }

  function topFor(minutes: number): number {
    return (minutes - rangeStart) * PX_PER_MIN;
  }

  // ---- drag a session to another time: the same drag, question and move as the calendar's day grid (use-session-drag.tsx), on this grid's scale and 15-minute step ----
  const trackRef = useRef<HTMLDivElement>(null);
  const weekday = dateKey ? new Date(`${dateKey}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }) : "";
  const drag = useSessionDrag({ trackRef, range: { startMin: rangeStart, endMin: rangeEnd }, step: 15, pxPerMinute: PX_PER_MIN, dateKey: dateKey ?? "", weekday, timezone: timeZone ?? DEFAULT_COACH_TIMEZONE, onMoved: () => onMoved?.() });
  const canDrag = !!dateKey && !!onMoved;
  // The drag ghost's colour, the same rule as the calendar's day grid: red for what would be refused (taken, inside the gap around a session, or a time already past), yellow for
  // a soft warning (outside the open hours or in time off), green for fine (review of 6b62d526).
  const dragging = drag.dragging;
  const dragProblem = dragging
    ? placementProblem({
        startMin: dragging.toMin,
        endMin: dragging.toMin + dragging.lengthMin,
        sessions: bookings.filter((b) => b.id !== dragging.bookingId).map(span),
        windows: windows.map((w) => ({ startMin: timeStrToMinutes(w.startTime), endMin: timeStrToMinutes(w.endTime) })),
        blocked: blocked.map(span),
        bufferMin: bufferMinutes,
      })
    : null;
  const dragGhostClass = (dragging && drag.isPast(dragging.toMin)) || (dragProblem && isHardClash(dragProblem)) ? "border-rust bg-rust/25" : dragProblem ? "border-yellow-500 bg-yellow-500/15" : "border-positive bg-positive/20";

  return (
    <div className="flex border border-steel/20 mb-6 max-w-2xl" style={{ paddingTop: GRID_EDGE_PX, paddingBottom: GRID_EDGE_PX }}>
      {sessionMenu.node}
      {drag.confirm}
      <div className="w-14 shrink-0 border-r border-steel/20 relative" style={{ height: gridHeight }}>
        {hourMarks.map((min) => (
          <div
            key={min}
            className="absolute right-2 -translate-y-1/2 font-body text-xs text-steel"
            style={{ top: topFor(min) }}
          >
            {formatMinutes(min)}
          </div>
        ))}
      </div>

      <div
        ref={trackRef}
        className={`flex-1 relative ${onPickTime ? "cursor-pointer" : ""}`}
        style={{ height: gridHeight }}
        role={onPickTime ? "button" : undefined}
        aria-label={onPickTime ? "Tap a time to add something" : undefined}
        onClick={
          onPickTime
            ? (e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                onPickTime(minutesToTimeInput(snapTapToMinutes(e.clientY - rect.top, rangeStart)));
              }
            : undefined
        }
      >
        {hourMarks.map((min) => (
          <div
            key={min}
            className="absolute left-0 right-0 border-t border-steel/25"
            style={{ top: topFor(min) }}
          />
        ))}

        {windows.map((w, i) => {
          const start = timeStrToMinutes(w.startTime);
          const end = timeStrToMinutes(w.endTime);
          return (
            <div
              key={i}
              className="absolute left-0 right-0 bg-positive/5"
              style={{ top: topFor(start), height: Math.max(0, (end - start) * PX_PER_MIN) }}
            />
          );
        })}

        {blocked.map((b) => {
          const { startMin: start, endMin: end } = span(b);
          return (
            <div
              key={b.id}
              className="absolute left-0 right-0 bg-steel/20 text-chalk px-2 py-0.5 overflow-hidden pointer-events-none"
              style={blockBox(start, end, rangeStart)}
            >
              <p className="font-body text-xs leading-tight truncate">
                {formatMinutes(start)} · {b.label}
              </p>
            </div>
          );
        })}

        {canceled.map((b) => {
          const { startMin: start, endMin: end } = span(b);
          return (
            <div
              key={`canceled-${b.id}`}
              className="absolute left-1 right-1 border border-dashed border-steel/50 text-steel px-2 py-0.5 overflow-hidden pointer-events-none"
              style={blockBox(start, end, rangeStart)}
              data-canceled-session
            >
              <p className="font-body text-xs leading-tight truncate">
                <span className="line-through">{formatMinutes(start)}</span> · {b.label}
              </p>
            </div>
          );
        })}

        {bookings.map((b) => {
          const { startMin: start, endMin: end } = span(b);
          const session = { bookingId: b.id, seriesId: b.seriesId ?? null, name: b.label, startMs: b.start.getTime(), endMs: b.end.getTime(), athleteId: b.athleteId ?? null, groupId: b.groupId ?? null };
          return (
            <button
              type="button"
              key={b.id}
              aria-haspopup="menu"
              aria-label={`${b.label}, ${formatMinutes(start)}. Open the session's menu`}
              className={`absolute left-1 right-1 bg-rust/80 text-graphite px-2 py-0.5 overflow-hidden text-left cursor-pointer ${drag.dragging?.bookingId === b.id ? "opacity-40" : ""}`}
              {...sessionMenu.handlersFor(session)}
              // a press that moves past a few pixels drags it (a mouse, a session still to come); anything less stays the tap that opens its menu
              onPointerDown={(e) => {
                sessionMenu.handlersFor(session).onPointerDown();
                if (canDrag) drag.startDrag(e, { bookingId: b.id, name: b.label, startMin: start, endMin: end, startMs: b.start.getTime() });
              }}
              style={{ ...blockBox(start, end, rangeStart), WebkitTouchCallout: "none", userSelect: "none" }}
              // a plain tap opens the same menu as press and hold (Nov 21: a tap did nothing); it never reaches the grid behind (which would start a new session there)
              onClick={sessionMenu.tapOpens(session)}
            >
              <p className="font-body text-xs font-medium leading-tight truncate">
                {formatMinutes(start)} · {b.label}
              </p>
            </button>
          );
        })}

        {drag.dragging && drag.dragging.toMin !== drag.dragging.fromMin && (
          <div className={`absolute left-1 right-1 border-2 border-dashed pointer-events-none px-2 py-0.5 ${dragGhostClass}`} style={blockBox(drag.dragging.toMin, drag.dragging.toMin + drag.dragging.lengthMin, rangeStart)} data-drag-ghost>
            <p className="font-body text-xs leading-tight truncate text-chalk">
              {formatMinutes(drag.dragging.toMin)} · {drag.dragging.name}
            </p>
          </div>
        )}

        {timedEvents.map((e) => {
          const start = timeStrToMinutes(e.time);
          return (
            <div
              key={e.id}
              className="absolute left-1 right-1 bg-moss/80 text-graphite px-2 py-0.5 overflow-hidden"
              style={{ top: topFor(start), height: 18 }}
              onClick={(ev) => ev.stopPropagation()}
            >
              <p className="font-body text-xs font-medium leading-tight truncate">
                {formatMinutes(start)} · Event · {e.title}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
