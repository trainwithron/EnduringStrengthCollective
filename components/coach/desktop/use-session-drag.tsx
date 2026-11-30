"use client";

import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { canDragSession, dragTargetMinute, isDrag, isPastDrop, moveBody, moveQuestion } from "@/lib/session-drag";
import type { Span } from "@/lib/day-time-grid";

// Drag a session to another time on a coach calendar time grid (Ron, Nov 30), shared by the calendar's in-place day grid (day-time-grid.tsx) and the day page's grid
// (day-hour-grid.tsx). A computer only (a mouse): a press that moves past a few pixels is a drag, anything less stays a click. While dragging, the grid draws a ghost at the
// snapped time (`dragging`); on drop, one question (`confirm`), and Move goes through the same route as the menu's Reschedule. A refusal shows that route's own message and the
// session stays where it was.

export interface DragSession {
  bookingId: string | null | undefined;
  name: string;
  startMin: number;
  endMin: number;
  startMs: number;
}
export interface Dragging {
  bookingId: string;
  name: string;
  fromMin: number;
  toMin: number;
  lengthMin: number;
}

// The click the browser sends after a drag is not a click on the session (its menu) or on the time behind it (a booking): swallowed once, at the release.
export function swallowNextClick() {
  const swallow = (ev: MouseEvent) => {
    ev.stopPropagation();
    ev.preventDefault();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  // a release that makes no click (it ended outside the window) must not leave the next real click swallowed
  setTimeout(() => window.removeEventListener("click", swallow, true), 0);
}

export function useSessionDrag(opts: {
  trackRef: RefObject<HTMLElement | null>;
  range: Span;
  step: number;
  pxPerMinute: number;
  dateKey: string;
  weekday: string;
  // the coach's clock, for "that time has already passed"
  timezone: string;
  // the coach has started another job: a picked client is put down
  onDragStart?: () => void;
  onMoved: () => void;
}): { dragging: Dragging | null; startDrag: (e: React.PointerEvent<HTMLElement>, s: DragSession) => void; confirm: ReactNode; isPast: (minute: number) => boolean } {
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const [moveAsk, setMoveAsk] = useState<(Dragging & { busy: boolean; error: string | null }) | null>(null);

  const isPast = (minute: number) => !!opts.dateKey && isPastDrop(opts.dateKey, minute, opts.timezone, Date.now());

  function startDrag(e: React.PointerEvent<HTMLElement>, s: DragSession) {
    const track = opts.trackRef.current;
    if (!track || !s.bookingId || !canDragSession({ pointerType: e.pointerType, button: e.button, bookingId: s.bookingId, startMs: s.startMs, now: Date.now() })) return;
    const bookingId = s.bookingId;
    const lengthMin = s.endMin - s.startMin;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const offsetOf = (min: number) => (min - opts.range.startMin) * opts.pxPerMinute;
    const grabOffsetPx = y0 - track.getBoundingClientRect().top - offsetOf(s.startMin);
    let moved = false;
    let toMin = s.startMin;
    const onMove = (ev: PointerEvent) => {
      // the release was lost (it happened outside the window, or the browser took the pointer): end the drag quietly, nothing asked, nothing swallowed (review of 6b62d526)
      if ((ev.buttons & 1) === 0) {
        cancel();
        return;
      }
      if (!moved) {
        if (!isDrag(ev.clientX - x0, ev.clientY - y0)) return;
        moved = true;
        opts.onDragStart?.();
      }
      toMin = dragTargetMinute({ pointerOffsetPx: ev.clientY - track.getBoundingClientRect().top, grabOffsetPx, range: opts.range, step: opts.step, lengthMin, pxPerMinute: opts.pxPerMinute });
      setDragging({ bookingId, name: s.name, fromMin: s.startMin, toMin, lengthMin });
    };
    const stopListening = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", onBlur);
    };
    // a drag that ends without a release we can see (pointercancel, the window losing focus, a move with the button already up): put it back, ask nothing
    const cancel = () => {
      stopListening();
      setDragging(null);
    };
    // The window losing focus while dragging: the drag ends; if the release still comes to the page, its click is swallowed (review of 0c2dc1db).
    const onBlur = () => {
      cancel();
      if (moved) armReleaseSwallow();
    };
    const onUp = () => {
      stopListening();
      if (!moved) return;
      swallowNextClick();
      setDragging(null);
      // dropped where it was, or on a time that has already passed: nothing to ask (the ghost was red)
      if (toMin !== s.startMin && !isPast(toMin)) setMoveAsk({ bookingId, name: s.name, fromMin: s.startMin, toMin, lengthMin, busy: false, error: null });
    };
    // Escape puts it back. The button is still held, so the click comes later, at the release: the swallow is set up then (review of c1244bbb), else it would land on the track
    // ("Pick a client first") or on the session it came back over (its Cancel).
    // Only a press that has become a drag takes Escape (a press still a click leaves it to the page).
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !moved) return;
      ev.preventDefault();
      ev.stopPropagation();
      stopListening();
      setDragging(null);
      armReleaseSwallow();
    };
    // After Escape the button is still held: the click comes at the release, so the swallow is set up then. A release that never comes here (pointercancel, the window losing
    // focus, a move with the button already up) takes the waiting swallow away, so a later real click is never eaten.
    const armReleaseSwallow = () => {
      const atRelease = () => {
        disarm();
        swallowNextClick();
      };
      const onArmedMove = (ev: PointerEvent) => {
        if ((ev.buttons & 1) === 0) disarm();
      };
      const disarm = () => {
        window.removeEventListener("pointerup", atRelease, true);
        window.removeEventListener("pointercancel", disarm);
        window.removeEventListener("blur", disarm);
        window.removeEventListener("pointermove", onArmedMove);
      };
      window.addEventListener("pointerup", atRelease, { capture: true, once: true });
      window.addEventListener("pointercancel", disarm, { once: true });
      window.addEventListener("blur", disarm, { once: true });
      window.addEventListener("pointermove", onArmedMove);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", onBlur);
  }

  async function confirmMove() {
    if (!moveAsk || moveAsk.busy) return;
    setMoveAsk({ ...moveAsk, busy: true, error: null });
    try {
      const res = await fetch("/api/bookings/move", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(moveBody(moveAsk.bookingId, opts.dateKey, moveAsk.toMin)) });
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
    opts.onMoved();
  }

  useEffect(() => {
    if (!moveAsk) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !moveAsk?.busy) setMoveAsk(null);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [moveAsk]);

  const confirm = moveAsk ? (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-graphite/70 sm:px-4" role="presentation" onClick={() => !moveAsk.busy && setMoveAsk(null)}>
      <div role="dialog" aria-modal="true" aria-label="Move this session" className="w-full sm:max-w-sm bg-graphite border-t sm:border border-steel/30 p-5" onClick={(e) => e.stopPropagation()} data-move-confirm>
        <p className="font-body text-base text-chalk">{moveQuestion({ name: moveAsk.name, weekday: opts.weekday, fromMin: moveAsk.fromMin, toMin: moveAsk.toMin })}</p>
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
  ) : null;

  return { dragging, startDrag, confirm, isPast };
}
