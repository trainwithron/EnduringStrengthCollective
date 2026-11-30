// The client picked for booking on the coach calendar (Ron, Nov 30: "if I have a client selected ... if I try to click on another client in the calendar, it will try to book
// over"). A picked client only ever books an EMPTY time; a session answers to its own click, and the pick is easy to put down. Pure, so it is tested.

// Choosing a client: the same one again puts the pick down; another one replaces it.
export function nextPick<T extends { athleteId: string }>(current: T | null, chosen: T): T | null {
  return current?.athleteId === chosen.athleteId ? null : chosen;
}

// The address without ?client= (the page reads the picked client from it on load), everything else kept.
export function hrefWithoutClient(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href, "http://x");
  } catch {
    return null;
  }
  if (!url.searchParams.has("client")) return null;
  url.searchParams.delete("client");
  const search = url.searchParams.toString();
  return `${url.pathname}${search ? `?${search}` : ""}${url.hash}`;
}

// Escape puts the pick down, unless it was meant for something else: a pop-up, menu or sheet that is open (it closes that first), or a box being typed in.
export function escapeClearsPick(e: { key: string; defaultPrevented: boolean; typing: boolean; overlayOpen: boolean }): boolean {
  return e.key === "Escape" && !e.defaultPrevented && !e.typing && !e.overlayOpen;
}
