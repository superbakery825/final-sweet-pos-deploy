import { transliterateText } from "@/lib/urdu-transliteration";

export interface SearchableItemLike {
  name: string;
  nameUrdu?: string | null;
  name_urdu?: string | null;
  barcode?: string | null;
}

/**
 * Compute relevance rank for an item against a search query:
 *   0 = exact match (English name, Urdu name, transliterated Urdu, or barcode)
 *   1 = prefix / starts-with match
 *   2 = contains / partial match
 *  -1 = no match
 */
export function getItemSearchRank(
  item: SearchableItemLike,
  normalizedQuery: string,
  normalizedQueryUrdu: string
): number {
  const name = (item.name || "").toLowerCase();
  const urduName = String(item.nameUrdu || item.name_urdu || "").toLowerCase();
  const barcode = String(item.barcode || "").toLowerCase();

  const hasUrduTranslit = Boolean(normalizedQueryUrdu && normalizedQueryUrdu !== normalizedQuery);

  // Tier 0: Exact match
  if (
    name === normalizedQuery ||
    (urduName && (urduName === normalizedQuery || (hasUrduTranslit && urduName === normalizedQueryUrdu))) ||
    (barcode && barcode === normalizedQuery)
  ) {
    return 0;
  }

  // Tier 1: Prefix / starts-with match
  if (
    name.startsWith(normalizedQuery) ||
    (urduName && (urduName.startsWith(normalizedQuery) || (hasUrduTranslit && urduName.startsWith(normalizedQueryUrdu)))) ||
    (barcode && barcode.startsWith(normalizedQuery))
  ) {
    return 1;
  }

  // Tier 2: Contains / partial match
  if (
    name.includes(normalizedQuery) ||
    (urduName && (urduName.includes(normalizedQuery) || (hasUrduTranslit && urduName.includes(normalizedQueryUrdu)))) ||
    (barcode && barcode.includes(normalizedQuery))
  ) {
    return 2;
  }

  return -1;
}

/**
 * Filter and sort items by search relevance (exact > prefix > contains),
 * with alphabetical tie-breaking within each tier.
 */
export function filterAndSortItems<T extends SearchableItemLike>(
  items: T[],
  rawQuery: string
): T[] {
  const normalizedQuery = rawQuery.trim().toLowerCase();
  if (!normalizedQuery) return items;

  const normalizedQueryUrdu = transliterateText(normalizedQuery).toLowerCase();

  const ranked: Array<{ item: T; rank: number }> = [];
  for (const item of items) {
    const rank = getItemSearchRank(item, normalizedQuery, normalizedQueryUrdu);
    if (rank !== -1) {
      ranked.push({ item, rank });
    }
  }

  ranked.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return (a.item.name || "").localeCompare(b.item.name || "", undefined, {
      sensitivity: "base",
    });
  });

  return ranked.map((r) => r.item);
}
