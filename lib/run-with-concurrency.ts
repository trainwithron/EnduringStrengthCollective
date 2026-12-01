// Runs `work` over every item with at most `limit` running at once, and returns the results in the items' order. A task that throws gives `undefined` in its place and never stops
// the others, so one failed item keeps everyone else's result. Used by the planner's "AI Suggest All" (several meal slots at a time, within the per-coach burst limit).
export async function runWithConcurrency<T, R>(items: readonly T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<(R | undefined)[]> {
  const results: (R | undefined)[] = new Array(items.length).fill(undefined);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await work(items[i], i);
      } catch {
        results[i] = undefined;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(Math.floor(limit) || 1, items.length)) }, worker));
  return results;
}
