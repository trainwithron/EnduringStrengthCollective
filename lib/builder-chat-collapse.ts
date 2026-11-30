// The program builder's "Build with AI" column folds away on the left (Ron, Nov 30: "the ai builder either needs to stay at the top of the page or be collapsible on the left"; with
// it open, the day cards were cut off on the right). Folded, it is a slim "AI" tab and the weeks get the width; the choice is kept on this device, open by default. Pure.

export const BUILDER_CHAT_COLLAPSED_KEY = "builder-chat-collapsed";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readChatCollapsed(storage: StorageLike | null | undefined): boolean {
  try {
    return storage?.getItem(BUILDER_CHAT_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeChatCollapsed(storage: StorageLike | null | undefined, collapsed: boolean): void {
  try {
    storage?.setItem(BUILDER_CHAT_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    // the choice still applies for this visit; it is just not remembered
  }
}

// The two columns on a wide screen: the chat (26rem, or the 44px tab when folded) and the weeks. Below the wide size the chat sits above the weeks as before.
export function builderGridClass(collapsed: boolean): string {
  return collapsed
    ? "@5xl:grid @5xl:grid-cols-[2.75rem_minmax(0,1fr)] @5xl:gap-4 @5xl:items-start"
    : "@5xl:grid @5xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] @5xl:gap-6 @5xl:items-start";
}

// New output from the builder while it is folded puts a dot on the tab: a message that is not the coach's own (what they typed, or the program they pasted) and not one read back from earlier.
// The Spotter's notes as one string: the same notes read again (a page refresh hands over a new array with the same notes in it) give the same string, so only notes that are
// really different put a dot on the tab (review of b9767c48).
export function spotterNotesKey(notes: { checkKind: string; patternKey: string; headline: string }[] | null | undefined): string {
  return (notes ?? []).map((n) => `${n.checkKind}|${n.patternKey}|${n.headline}`).join("\n");
}

export function isNewOutput(last: { kind: string; historic?: boolean } | undefined): boolean {
  return !!last && last.kind !== "coach" && last.kind !== "import" && !last.historic;
}
