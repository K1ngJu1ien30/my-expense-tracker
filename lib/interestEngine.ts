// ============================================================================
// Interest & Finance Charges Projection Engine (Phase 3C)
// ============================================================================

import type { Account, CreditCardStatement, InterestProjection } from "./types";
import { dateKeyToUtcMs, formatLocalDate, roundCurrency } from "./utils";

export const APR_TIER_PRESETS = [
  {
    tier: 1,
    apr: 15.0,
    label: "Tier 1: 15.0% p.a.",
    description: "Prompt payments for 10+ consecutive months (Bank Tier 1)",
  },
  {
    tier: 2,
    apr: 17.0,
    label: "Tier 2: 17.0% p.a.",
    description: "Prompt payments for 8-9 consecutive months (Bank Tier 2)",
  },
  {
    tier: 3,
    apr: 18.0,
    label: "Tier 3: 18.0% p.a.",
    description: "Standard / Default rate for new cardholders",
  },
] as const;

/**
 * Pure function: calculates finance charge projections and grace period status.
 *
 * INVARIANT: This calculation is strictly for informational display and warnings.
 * Antigravity NEVER silently posts predicted interest to actual financial records.
 */
export function calculateInterestProjection(params: {
  activeCard: Account;
  cardDebt: number;
  latestStatement?: CreditCardStatement | null;
  statementRemaining: number;
  minimumRemaining: number;
  referenceDateStr?: string;
}): InterestProjection {
  const {
    activeCard,
    latestStatement,
    statementRemaining,
    minimumRemaining,
    referenceDateStr = formatLocalDate(),
  } = params;

  // 1. Determine effective APR (default to 15.0% standard if unconfigured)
  const rawApr = activeCard.cardDetails?.apr ?? (activeCard as unknown as { apr?: number }).apr;
  const apr = typeof rawApr === "number" && rawApr >= 0 ? rawApr : 15.0;
  const dailyRatePct = roundCurrency((apr / 365) * 100) / 100;

  const todayTime = dateKeyToUtcMs(referenceDateStr);

  // 2. Revolving-debt interest warnings/projections ONLY trigger when an actual
  // issued statement exists with due_date < today and remaining_balance > 0.
  if (latestStatement && !latestStatement.isSettled && statementRemaining > 0.005) {
    const dueTime = dateKeyToUtcMs(latestStatement.dueDate);
    const diffDays = Math.round((dueTime - todayTime) / 86400000);
    const isOverdue = diffDays < 0;

    if (isOverdue) {
      const baseBalance = roundCurrency(statementRemaining);
      const dailyInterest = (baseBalance * (apr / 100)) / 365;
      const monthlyInterest = dailyInterest * 30;

      // Late payment fee: standard Malaysian credit card rule is 1% of total unpaid balance, min RM 10, max RM 100
      const potentialLateFee =
        minimumRemaining > 0
          ? Math.min(100, Math.max(10, roundCurrency(baseBalance * 0.01)))
          : 0;

      return {
        apr,
        dailyRatePct,
        unpaidBalance: baseBalance,
        estimatedDailyCharge: roundCurrency(dailyInterest),
        estimatedMonthlyCharge: roundCurrency(monthlyInterest),
        gracePeriodActive: false,
        isOverdue: true,
        potentialLateFee: roundCurrency(potentialLateFee),
        daysRemainingInCycle: 0,
      };
    }

    // Unpaid statement still within grace period (due_date >= today)
    return {
      apr,
      dailyRatePct,
      unpaidBalance: roundCurrency(statementRemaining),
      estimatedDailyCharge: 0,
      estimatedMonthlyCharge: 0,
      gracePeriodActive: true,
      isOverdue: false,
      potentialLateFee: 0,
      daysRemainingInCycle: Math.max(0, diffDays),
    };
  }

  // 3. No statement recorded, or statement settled (even when unbilled cardDebt > 0)
  return {
    apr,
    dailyRatePct,
    unpaidBalance: 0,
    estimatedDailyCharge: 0,
    estimatedMonthlyCharge: 0,
    gracePeriodActive: true,
    isOverdue: false,
    potentialLateFee: 0,
    daysRemainingInCycle: latestStatement
      ? Math.max(0, Math.round((dateKeyToUtcMs(latestStatement.dueDate) - todayTime) / 86400000))
      : 0,
  };
}
