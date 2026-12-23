/** Does something with every item, some at a time. The models' own pace decides how many calls really run together. */
export const AT_ONCE = 100;

export async function forEachTogether<Item>(
  items: Item[],
  work: (item: Item) => Promise<void>,
  atOnce = AT_ONCE,
): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
}

/** Groups of items, none larger than `most`; an item that is larger on its own gets its own group. */
export function groupsOf<Item>(items: Item[], sizeOf: (item: Item) => number, most: number): Item[][] {
  const groups: Item[][] = [];
  let size = Infinity;
  for (const item of items) {
    const own = sizeOf(item);
    if (size + own > most) {
      groups.push([]);
      size = 0;
    }
    groups[groups.length - 1].push(item);
    size += own;
  }
  return groups;
}
