import { isPersonalExpense, isPersonalIncome } from "@/lib/sharedPools";
import type { Transaction } from "@/lib/types";

export type AdaptiveLayoutMode = "single-row" | "compact-grid" | "expandable";

const MS_PER_DAY = 86_400_000;

/**
 * Determine the adaptive layout mode from the total number of items:
 * - 1–4: single clean equal-width row
 * - 5–8: compact 2-row wrap grid
 * - 9+:  Top 6 + expandable "All (N)" grid with search
 */
export function getAdaptiveLayoutMode(count: number): AdaptiveLayoutMode {
  if (count <= 4) return "single-row";
  if (count <= 8) return "compact-grid";
  return "expandable";
}

function parseTxTimestampMs(dateStr: string | undefined): number | null {
  if (!dateStr) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split("-").map(Number);
    return Date.UTC(y, m - 1, d, 12, 0, 0);
  }
  const parsed = Date.parse(dateStr);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Recency-weighted score for a single transaction:
 * - 0–14 days:  3.0 down to 2.0 (strong recent boost)
 * - 15–60 days: 1.8 down to 0.5 (smooth decay)
 * - > 60 days:  0.15 baseline so historical habits still beat unused items
 */
function getRecencyWeight(dateStr: string | undefined, nowMs: number): number {
  const txMs = parseTxTimestampMs(dateStr);
  if (txMs === null) return 0.15;
  const ageDays = Math.max(0, (nowMs - txMs) / MS_PER_DAY);
  if (ageDays <= 14) {
    return 3.0 - (ageDays / 14) * 1.0;
  }
  if (ageDays <= 60) {
    return 1.8 - ((ageDays - 14) / 46) * 1.3;
  }
  return 0.15;
}

function sortByPinnedAndScore(
  items: string[],
  scores: Map<string, number>,
  pinned: string[]
): string[] {
  const pinnedSet = new Set(pinned);
  const originalIndex = new Map<string, number>();
  items.forEach((item, idx) => originalIndex.set(item, idx));

  return [...items].sort((a, b) => {
    const aPinned = pinnedSet.has(a);
    const bPinned = pinnedSet.has(b);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;

    const scoreDiff = (scores.get(b) ?? 0) - (scores.get(a) ?? 0);
    if (Math.abs(scoreDiff) > 1e-6) return scoreDiff;

    return (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0);
  });
}

/**
 * Rank account names by pinned status + recency-weighted transaction frequency.
 */
export function rankAccountsByUsage(
  accounts: string[],
  transactions: Transaction[],
  pinnedAccounts: string[] = [],
  nowMs: number = Date.now()
): string[] {
  if (accounts.length <= 1) return accounts;

  const scores = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.deleted_at) continue;
    const weight = getRecencyWeight(tx.date, nowMs);
    if (tx.account) {
      scores.set(tx.account, (scores.get(tx.account) ?? 0) + weight);
    }
    if (tx.to_account) {
      scores.set(tx.to_account, (scores.get(tx.to_account) ?? 0) + weight * 0.75);
    }
  }

  return sortByPinnedAndScore(accounts, scores, pinnedAccounts);
}

/**
 * Rank category names by pinned status + recency-weighted usage for the active txType.
 * Uses `isPersonalExpense` / `isPersonalIncome` so shared-pool ledger entries do not
 * distort personal category rankings.
 */
export function rankCategoriesByUsage(
  categories: string[],
  transactions: Transaction[],
  pinnedCategories: string[] = [],
  txType: "expense" | "income" | "transfer" = "expense",
  nowMs: number = Date.now()
): string[] {
  if (categories.length <= 1) return categories;

  const scores = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.deleted_at || !tx.category) continue;
    if (txType === "expense" && !isPersonalExpense(tx)) continue;
    if (txType === "income" && !isPersonalIncome(tx)) continue;
    if (txType === "transfer" && tx.type !== "transfer") continue;

    const weight = getRecencyWeight(tx.date, nowMs);
    scores.set(tx.category, (scores.get(tx.category) ?? 0) + weight);
  }

  return sortByPinnedAndScore(categories, scores, pinnedCategories);
}

/**
 * Return the Top N items to display in collapsed 9+ mode, ensuring the currently
 * selected item remains visible even if it sits outside the top slice.
 */
export function computeVisibleTopItems<T extends string>(
  rankedItems: T[],
  selectedValue: string,
  limit: number = 6
): T[] {
  if (rankedItems.length <= limit) return rankedItems;
  const top = rankedItems.slice(0, limit);
  if (!selectedValue || top.includes(selectedValue as T)) {
    return top;
  }
  const found = rankedItems.find((item) => item === selectedValue);
  if (!found) return top;
  return [...top.slice(0, Math.max(0, limit - 1)), found];
}
