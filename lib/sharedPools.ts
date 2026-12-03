// ============================================================================
// Prepaid Shared Subscription Pools — Pure Accounting & Schedule Engine
// ============================================================================

import type { SharedPool, Transaction } from "./types";
import { getLocalDateKeyFromIso } from "./utils";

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
