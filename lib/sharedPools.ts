// ============================================================================
// Prepaid Shared Subscription Pools — Pure Accounting & Schedule Engine
// ============================================================================

import type { SharedPool, SharedPoolCycle, Transaction } from "./types";
import { dateKeyToUtcMs, getLocalDateKeyFromIso } from "./utils";

/**
 * Returns true if a transaction represents a real personal expense (not deleted,
 * and not a friends' share drawdown from a shared pool reserve).
 */
export function isPersonalExpense(tx: Transaction): boolean {
  return tx.type === "Expense" && !tx.deleted_at && tx.pool_entry_type !== "pool_drawdown";
}

/**
 * Returns true if a transaction represents real personal income (not deleted,
 * and not an upfront friend deposit into a shared pool reserve).
 */
export function isPersonalIncome(tx: Transaction): boolean {
  return tx.type === "Income" && !tx.deleted_at && tx.pool_entry_type !== "pool_deposit";
}

export type CycleSplitCentsResult = {
  cycleNumber: number;
  cycleCostCents: number;
  nominalUserShareCents: number;
  nominalFriendsShareCents: number;
  /** Actual personal expense cents posted (includes any uncovered friend shortfall). */
  userShareCents: number;
  /** Actual friends' reserve drawdown cents posted. */
  friendsShareCents: number;
  friendsReserveDeductedCents: number;
  userPrefundDeductedCents: number;
  /** Positive when friends_reserve_balance was lower than nominalFriendsShareCents. */
  shortfallCents: number;
};

/**
 * Computes exact integer-cent split for cycle `k` (`1 <= k <= cyclesTotal`).
 * Mirrors the PostgreSQL `log_shared_pool_cycle` RPC bit-for-bit so UI previews
 * and database ledger entries never disagree by even 1 sen.
 */
export function computeCycleSplitCents(params: {
  cycleNumber: number;
  cyclesTotal: number;
  cycleCostCents: number;
  userSlots: number;
  totalMembers: number;
  friendsReserveCents?: number;
  userPrefundCents?: number;
}): CycleSplitCentsResult {
  const {
    cycleNumber,
    cyclesTotal,
    cycleCostCents,
    userSlots,
    totalMembers,
    friendsReserveCents,
    userPrefundCents,
  } = params;

  const safeMembers = Math.max(2, Math.floor(totalMembers));
  const safeUserSlots = Math.min(safeMembers - 1, Math.max(1, Math.floor(userSlots)));
  const safeCyclesTotal = Math.max(1, Math.floor(cyclesTotal));
  const k = Math.min(safeCyclesTotal, Math.max(1, Math.floor(cycleNumber)));
  const costCents = Math.max(0, Math.round(cycleCostCents));

  const prevCumUser = Math.floor(((k - 1) * costCents * safeUserSlots) / safeMembers);
  const currCumUser = Math.floor((k * costCents * safeUserSlots) / safeMembers);
  let userShareCents = currCumUser - prevCumUser;
  let friendsShareCents = costCents - userShareCents;

  const dustTolerance = Math.max(5, safeMembers);

  if (friendsReserveCents !== undefined) {
    const reserveCents = Math.max(0, Math.round(friendsReserveCents));
    if (k === safeCyclesTotal && Math.abs(reserveCents - friendsShareCents) <= dustTolerance) {
      friendsShareCents = Math.min(costCents, reserveCents);
      userShareCents = costCents - friendsShareCents;
    }

    const friendsDeductCents = Math.min(friendsShareCents, reserveCents);
    const shortfallCents = Math.max(0, friendsShareCents - friendsDeductCents);
    const actualUserCents = costCents - friendsDeductCents;

    let userPrefundDeductCents = 0;
    if (userPrefundCents !== undefined) {
      const prefundCents = Math.max(0, Math.round(userPrefundCents));
      userPrefundDeductCents = Math.min(actualUserCents, prefundCents);
      if (k === safeCyclesTotal && prefundCents - userPrefundDeductCents <= dustTolerance) {
        userPrefundDeductCents = prefundCents;
      }
    }

    return {
      cycleNumber: k,
      cycleCostCents: costCents,
      nominalUserShareCents: currCumUser - prevCumUser,
      nominalFriendsShareCents: costCents - (currCumUser - prevCumUser),
      userShareCents: actualUserCents,
      friendsShareCents: friendsDeductCents,
      friendsReserveDeductedCents: friendsDeductCents,
      userPrefundDeductedCents: userPrefundDeductCents,
      shortfallCents,
    };
  }

  return {
    cycleNumber: k,
    cycleCostCents: costCents,
    nominalUserShareCents: userShareCents,
    nominalFriendsShareCents: friendsShareCents,
    userShareCents,
    friendsShareCents,
    friendsReserveDeductedCents: friendsShareCents,
    userPrefundDeductedCents: userShareCents,
    shortfallCents: 0,
  };
}

export type PoolSchedulePreview = {
  cycleCostCents: number;
  totalPoolCostCents: number;
  perSlotTotalCents: number;
  userAnnualTotalCents: number;
  friendsAnnualTotalCents: number;
  oddCycleUserCents: number;
  oddCycleFriendsCents: number;
  evenCycleUserCents: number;
  evenCycleFriendsCents: number;
  hasAlternatingSplit: boolean;
  cycles: Array<{
    cycleNumber: number;
    userShareCents: number;
    friendsShareCents: number;
  }>;
};

/**
 * Previews the full multi-cycle schedule & per-member annual totals when
 * creating or editing a Shared Pool.
 */
export function computePoolSchedulePreview(params: {
  totalCycleCost: number;
  totalMembers: number;
  userSlots: number;
  cyclesTotal: number;
}): PoolSchedulePreview {
  const safeMembers = Math.max(2, Math.floor(params.totalMembers || 2));
  const safeUserSlots = Math.min(safeMembers - 1, Math.max(1, Math.floor(params.userSlots || 1)));
  const safeCycles = Math.max(1, Math.floor(params.cyclesTotal || 12));
  const cycleCostCents = Math.max(0, Math.round(Number(params.totalCycleCost || 0) * 100));

  const totalPoolCostCents = cycleCostCents * safeCycles;
  const perSlotTotalCents = Math.round(totalPoolCostCents / safeMembers);

  const cycles: Array<{ cycleNumber: number; userShareCents: number; friendsShareCents: number }> = [];
  let userAnnualTotalCents = 0;
  let friendsAnnualTotalCents = 0;

  for (let k = 1; k <= safeCycles; k++) {
    const split = computeCycleSplitCents({
      cycleNumber: k,
      cyclesTotal: safeCycles,
      cycleCostCents,
      userSlots: safeUserSlots,
      totalMembers: safeMembers,
    });
    cycles.push({
      cycleNumber: k,
      userShareCents: split.userShareCents,
      friendsShareCents: split.friendsShareCents,
    });
    userAnnualTotalCents += split.userShareCents;
    friendsAnnualTotalCents += split.friendsShareCents;
  }

  const c1 = cycles[0] ?? { userShareCents: 0, friendsShareCents: 0 };
  const c2 = cycles[1] ?? c1;

  return {
    cycleCostCents,
    totalPoolCostCents,
    perSlotTotalCents,
    userAnnualTotalCents,
    friendsAnnualTotalCents,
    oddCycleUserCents: c1.userShareCents,
    oddCycleFriendsCents: c1.friendsShareCents,
    evenCycleUserCents: c2.userShareCents,
    evenCycleFriendsCents: c2.friendsShareCents,
    hasAlternatingSplit: c1.userShareCents !== c2.userShareCents,
    cycles,
  };
}

export type AccountPoolReserveSummary = {
  holdingAccountId: string;
  friendsReserveCents: number;
  userPrefundCents: number;
  totalReservedCents: number;
  activePoolCount: number;
};

/**
 * Returns true when a pool should still appear as carrying active reserves
 * (either not completed, or completed with residual non-zero reserve balances).
 */
export function hasActivePoolReserve(pool: SharedPool): boolean {
  const friendsCents = Math.max(0, Math.round(Number(pool.friendsReserveBalance || 0) * 100));
  const userCents = Math.max(0, Math.round(Number(pool.userPrefundBalance || 0) * 100));
  return pool.status !== "completed" || friendsCents + userCents > 0;
}

/**
 * Aggregates active pool reserves per holding account in integer cents.
 */
export function computeAccountPoolReserves(
  sharedPools: SharedPool[] = []
): Map<string, AccountPoolReserveSummary> {
  const map = new Map<string, AccountPoolReserveSummary>();

  for (const pool of sharedPools) {
    if (!pool.holdingAccountId) continue;
    if (!hasActivePoolReserve(pool)) continue;
    const friendsCents = Math.max(0, Math.round(Number(pool.friendsReserveBalance || 0) * 100));
    const userCents = Math.max(0, Math.round(Number(pool.userPrefundBalance || 0) * 100));
    const totalCents = friendsCents + userCents;

    const existing = map.get(pool.holdingAccountId) || {
      holdingAccountId: pool.holdingAccountId,
      friendsReserveCents: 0,
      userPrefundCents: 0,
      totalReservedCents: 0,
      activePoolCount: 0,
    };

    existing.friendsReserveCents += friendsCents;
    existing.userPrefundCents += userCents;
    existing.totalReservedCents += totalCents;
    existing.activePoolCount += 1;

    map.set(pool.holdingAccountId, existing);
  }

  return map;
}

/**
 * Computes the next upcoming billing date (`YYYY-MM-DD`) clamped to each month's length.
 */
export function computeNextBillingDate(
  billingDay: number,
  lastBilledAt?: string | null,
  referenceDate: Date = new Date()
): string {
  const clampedDay = Math.min(31, Math.max(1, Math.floor(billingDay || 1)));
  const buildDate = (year: number, monthIndex: number): Date => {
    const lastDayOfMonth = new Date(year, monthIndex + 1, 0).getDate();
    return new Date(year, monthIndex, Math.min(clampedDay, lastDayOfMonth));
  };

  let baseYear = referenceDate.getFullYear();
  let baseMonth = referenceDate.getMonth();

  // If billed in the current calendar month, target the next month
  if (lastBilledAt) {
    const lastKey = getLocalDateKeyFromIso(lastBilledAt);
    const [lyStr, lmStr] = lastKey.split("-");
    const ly = Number(lyStr);
    const lm = Number(lmStr) - 1;
    if (!Number.isNaN(ly) && !Number.isNaN(lm) && (ly > baseYear || (ly === baseYear && lm >= baseMonth))) {
      baseYear = ly;
      baseMonth = lm + 1;
    }
  } else {
    const thisMonthBill = buildDate(baseYear, baseMonth);
    const todayStart = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
    if (thisMonthBill < todayStart) {
      baseMonth += 1;
    }
  }

  const target = buildDate(baseYear, baseMonth);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, "0");
  const d = String(target.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Detects whether a parsed bank/credit-card statement import row matches an
 * already-logged Shared Pool cycle bill (`pool_personal_share` + `pool_drawdown`),
 * upfront friend deposit (`pool_deposit`), or self-prefund transfer (`pool_prefund`)
 * within ±3 calendar days on the same account.
 */
export function findPoolMatchForStatementRow(
  row: { date: string; amount: number; type: "Expense" | "Income" },
  accountId: string | undefined,
  accountName: string,
  transactions: Transaction[],
  sharedPoolCycles: SharedPoolCycle[] = []
): { matched: boolean; reason?: string } {
  if (!row.date || !Number.isFinite(row.amount) || row.amount <= 0) {
    return { matched: false };
  }

  const rowDateMs = dateKeyToUtcMs(row.date);
  if (Number.isNaN(rowDateMs)) return { matched: false };

  const targetAccLower = (accountName || "").trim().toLowerCase();
  const rowCents = Math.round(row.amount * 100);
  const THREE_DAYS_MS = 3 * 86400000;

  const sameSourceAccount = (tx: Transaction): boolean => {
    if (accountId && tx.account_id === accountId) return true;
    return Boolean(targetAccLower) && (tx.account || "").trim().toLowerCase() === targetAccLower;
  };

  const sameDestAccount = (tx: Transaction): boolean => {
    if (accountId && tx.to_account_id === accountId) return true;
    return Boolean(targetAccLower) && (tx.to_account || "").trim().toLowerCase() === targetAccLower;
  };

  if (row.type === "Income") {
    for (const tx of transactions) {
      if (tx.deleted_at || !tx.pool_id) continue;
      const txKey = getLocalDateKeyFromIso(tx.date);
      const diffMs = Math.abs(rowDateMs - dateKeyToUtcMs(txKey));
      if (diffMs > THREE_DAYS_MS) continue;
      const txCents = Math.round(Number(tx.amount || 0) * 100);
      if (Math.abs(txCents - rowCents) > 1) continue;

      if (tx.pool_entry_type === "pool_deposit" && sameSourceAccount(tx)) {
        return { matched: true, reason: "Matches Shared Pool deposit" };
      }
      if (tx.type === "Transfer" && tx.pool_entry_type === "pool_prefund" && sameDestAccount(tx)) {
        return { matched: true, reason: "Matches Shared Pool prefund" };
      }
    }
    return { matched: false };
  }

  // Expense: check source side of pool_prefund Transfer rows
  for (const tx of transactions) {
    if (tx.deleted_at || !tx.pool_id) continue;
    if (tx.type === "Transfer" && tx.pool_entry_type === "pool_prefund" && sameSourceAccount(tx)) {
      const txKey = getLocalDateKeyFromIso(tx.date);
      const diffMs = Math.abs(rowDateMs - dateKeyToUtcMs(txKey));
      if (diffMs > THREE_DAYS_MS) continue;
      const txCents = Math.round(Number(tx.amount || 0) * 100);
      if (Math.abs(txCents - rowCents) <= 1) {
        return { matched: true, reason: "Matches Shared Pool prefund" };
      }
    }
  }

  // Expense: match cycle pairs explicitly via sharedPoolCycles (personalTxId / drawdownTxId)
  const txById = new Map<string, Transaction>();
  for (const tx of transactions) {
    if (!tx.deleted_at && tx.id) txById.set(tx.id, tx);
  }

  const coveredTxIds = new Set<string>();
  for (const cycle of sharedPoolCycles) {
    const cycleTxs: Transaction[] = [];
    if (cycle.personalTxId) {
      const pTx = txById.get(cycle.personalTxId);
      if (pTx) {
        cycleTxs.push(pTx);
        coveredTxIds.add(pTx.id);
      }
    }
    if (cycle.drawdownTxId) {
      const dTx = txById.get(cycle.drawdownTxId);
      if (dTx) {
        cycleTxs.push(dTx);
        coveredTxIds.add(dTx.id);
      }
    }

    if (cycleTxs.length === 0) continue;
    if (!cycleTxs.some(sameSourceAccount)) continue;

    const cycleDateMs = dateKeyToUtcMs(cycle.billingDate);
    const dateMatches =
      (!Number.isNaN(cycleDateMs) && Math.abs(rowDateMs - cycleDateMs) <= THREE_DAYS_MS) ||
      cycleTxs.some((t) => {
        const txMs = dateKeyToUtcMs(getLocalDateKeyFromIso(t.date));
        return !Number.isNaN(txMs) && Math.abs(rowDateMs - txMs) <= THREE_DAYS_MS;
      });
    if (!dateMatches) continue;

    const cycleTotalCents = cycleTxs.reduce(
      (sum, t) => sum + Math.round(Number(t.amount || 0) * 100),
      0
    );
    if (Math.abs(cycleTotalCents - rowCents) <= 1) {
      return { matched: true, reason: "Already logged via Shared Pool" };
    }
  }

  // Fallback for uncovered cycle rows (e.g. callers without sharedPoolCycles hydrated)
  const cycleBuckets = new Map<string, { dateMs: number; totalCents: number }>();
  for (const tx of transactions) {
    if (
      tx.deleted_at ||
      !tx.pool_id ||
      coveredTxIds.has(tx.id) ||
      (tx.pool_entry_type !== "pool_personal_share" && tx.pool_entry_type !== "pool_drawdown")
    ) {
      continue;
    }
    if (!sameSourceAccount(tx)) continue;
    const txKey = getLocalDateKeyFromIso(tx.date);
    const txMs = dateKeyToUtcMs(txKey);
    if (Math.abs(rowDateMs - txMs) > THREE_DAYS_MS) continue;

    const bucketKey = `${tx.pool_id}__${txKey}`;
    const bucket = cycleBuckets.get(bucketKey) || { dateMs: txMs, totalCents: 0 };
    bucket.totalCents += Math.round(Number(tx.amount || 0) * 100);
    cycleBuckets.set(bucketKey, bucket);
  }

  for (const bucket of cycleBuckets.values()) {
    if (Math.abs(bucket.totalCents - rowCents) <= 1) {
      return { matched: true, reason: "Already logged via Shared Pool" };
    }
  }

  return { matched: false };
}
