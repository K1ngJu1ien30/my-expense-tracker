"use client";

import { useState, useMemo, useCallback, useEffect } from "react";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  CreditCard,
  FileText,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Gift,
  Sparkles,
  Settings,
  Sliders,
} from "lucide-react";
import Link from "next/link";
import { useAccounts, useAuthPrefs, useCreditCards, useLedger, useUIActions } from "@/lib/context";
import { NativeHaptics } from "@/lib/haptics";
import { cn, dateKeyToUtcMs, formatLocalDate, getLocalDateKeyFromIso, isValidUuid, roundCurrency } from "@/lib/utils";
import { calculateAccountBalances, convertCurrencySafe } from "@/lib/balance";
import {
  calculateStatementRemaining,
  calculateMinimumRemaining,
} from "@/lib/hooks/useCreditCardPayments";
import type { Account, CreditCardStatement, Transaction, FinanceChargeType } from "@/lib/types";
import { deriveCreditCardReminders } from "@/lib/creditCardReminders";
import {
  calculateEstimatedCashback,
  calculateConfirmedCashback,
} from "@/lib/cashbackEngine";
import {
  calculateInterestProjection,
} from "@/lib/interestEngine";

const ConsolidatedCardsView = dynamic(() => import("@/components/credit-cards/ConsolidatedCardsView"), { ssr: false });
const CardSettingsSheet = dynamic(() => import("@/components/credit-cards/CardSettingsSheet"), { ssr: false });
const CreditCardCashbackModal = dynamic(() => import("@/components/CreditCardCashbackModal"), { ssr: false });
const CreditCardFinanceChargeModal = dynamic(() => import("@/components/CreditCardFinanceChargeModal"), { ssr: false });

const INITIAL_ACTIVITY_LIMIT = 5;

function formatCompactMoney(amount: number): string {
  return amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function CreditCardsDashboardPage() {
  const { currency, exchangeRates, accentColor } = useAuthPrefs();
  const { accountObjects, updateCreditCardDetails } = useAccounts();
  const { transactions, addTransaction } = useLedger();
  const {
    statements,
    creditCardPayments,
    creditCardAllocations,
    rewardsConfigs,
    cashbackRecords,
    saveRewardsConfig,
    recordConfirmedCashback,
  } = useCreditCards();
  const { openCreditCardPayment, triggerToast } = useUIActions();

  const [showCashbackModal, setShowCashbackModal] = useState(false);
  const [cashbackModalTab, setCashbackModalTab] = useState<"record" | "rules">("record");
  const [showFinanceChargeModal, setShowFinanceChargeModal] = useState(false);
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  const [activityTab, setActivityTab] = useState<"charges" | "repayments">("charges");
  const [showAllCharges, setShowAllCharges] = useState(false);
  const [showAllRepayments, setShowAllRepayments] = useState(false);

  // Pre-warm lazy credit-card modal chunks on idle so opening Pay Card or
  // Record Statement transitions immediately without a chunk-load stall.
  useEffect(() => {
    const warm = () => {
      void import("@/components/CreditCardPaymentModal");
      void import("@/components/credit-cards/CardSettingsSheet");
      void import("@/components/CreditCardCashbackModal");
      void import("@/components/CreditCardFinanceChargeModal");
    };
    const id =
      typeof window !== "undefined" && "requestIdleCallback" in window
        ? (window as Window & { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback(warm)
        : setTimeout(warm, 350);
    return () => {
      if (typeof window !== "undefined" && "cancelIdleCallback" in window && typeof id === "number") {
        (window as Window & { cancelIdleCallback: (h: number) => void }).cancelIdleCallback(id);
      } else {
        clearTimeout(id as ReturnType<typeof setTimeout>);
      }
    };
  }, []);

  // Close settings sheet on Escape key
  useEffect(() => {
    if (!showSettingsSheet) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowSettingsSheet(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showSettingsSheet]);

  // ─── Filter credit card accounts ─────────────────────────────────────────
  const creditCards = useMemo(
    () => accountObjects.filter((a) => a.kind === "credit_card" && !a.isArchived),
    [accountObjects]
  );

  // Active card tab: "all" or specific card ID — derive safe fallback so
  // archiving/deleting the selected card or async hydration never renders blank.
  const [selectedCardId, setSelectedCardId] = useState<string>(() =>
    creditCards.length > 0 ? creditCards[0].id || creditCards[0].name : "all"
  );
  const effectiveSelectedCardId = useMemo(() => {
    if (selectedCardId === "all") {
      return creditCards.length <= 1 && creditCards.length > 0
        ? creditCards[0].id || creditCards[0].name
        : "all";
    }
    const stillExists = creditCards.some((c) => (c.id || c.name) === selectedCardId);
    if (stillExists) return selectedCardId;
    return creditCards.length > 0 ? creditCards[0].id || creditCards[0].name : "all";
  }, [creditCards, selectedCardId]);

  // Synchronize balances from centralized engine
  const balancesData = useMemo(
    () => calculateAccountBalances(accountObjects, transactions),
    [accountObjects, transactions]
  );

  // In-app credit card reminders derivation (used for All Cards summary view)
  const allReminders = useMemo(() => {
    return deriveCreditCardReminders({
      accountObjects,
      statements,
      creditCardPayments,
      creditCardAllocations,
      accountBalances: balancesData.balancesByName,
    });
  }, [
    accountObjects,
    statements,
    creditCardPayments,
    creditCardAllocations,
    balancesData.balancesByName,
  ]);

  // Find active card object
  const activeCard = useMemo(
    () => creditCards.find((c) => (c.id || c.name) === effectiveSelectedCardId) || null,
    [creditCards, effectiveSelectedCardId]
  );

  const cardCurrency = (activeCard?.currencyCode || currency).trim().toUpperCase();

  // Only show issuer eyebrow when distinct from card name (avoids e.g. small "UOB" above large "UOB")
  const showIssuerEyebrow = useMemo(() => {
    if (!activeCard) return false;
    const issuer = (activeCard.cardDetails?.issuer || "").trim();
    if (!issuer) return false;
    const issuerLower = issuer.toLowerCase();
    const nameLower = activeCard.name.trim().toLowerCase();
    return issuerLower !== nameLower && !nameLower.startsWith(issuerLower);
  }, [activeCard]);

  // Active card rewards config & derivations (Phase 3B)
  const activeCardRewardsConfig = useMemo(() => {
    if (!activeCard) return null;
    const cardId = activeCard.id || activeCard.name;
    return rewardsConfigs[cardId] || rewardsConfigs[activeCard.name] || null;
  }, [activeCard, rewardsConfigs]);

  const estimatedCashback = useMemo(() => {
    if (!activeCard) return null;
    return calculateEstimatedCashback({
      activeCard,
      transactions,
      config: activeCardRewardsConfig,
      latestStatementDate: null,
    });
  }, [activeCard, transactions, activeCardRewardsConfig]);

  const confirmedCashback = useMemo(() => {
    if (!activeCard) return null;
    return calculateConfirmedCashback({
      cardIdOrName: activeCard.id || activeCard.name,
      cashbackRecords,
    });
  }, [activeCard, cashbackRecords]);

  // ─── Consolidated Totals across all credit cards (multi-currency safe) ───
  const consolidated = useMemo(() => {
    let totalDebtCents = 0;
    let totalLimitCents = 0;
    let cardsWithLimitCount = 0;

    creditCards.forEach((card) => {
      const cardCur = card.currencyCode || currency;
      const bal =
        balancesData.balancesByName[card.name] ??
        (Number(card.openingBalance) || 0);
      const cardDebt = bal < 0 ? Math.abs(bal) : 0;
      if (cardDebt > 0) {
        const convDebt = convertCurrencySafe(cardDebt, cardCur, currency, { liveRates: exchangeRates });
        if (convDebt.isKnown) totalDebtCents += Math.round(convDebt.amount * 100);
      }

      const limit = Number(card.creditLimit || 0);
      if (limit > 0) {
        const convLim = convertCurrencySafe(limit, cardCur, currency, { liveRates: exchangeRates });
        if (convLim.isKnown) totalLimitCents += Math.round(convLim.amount * 100);
        cardsWithLimitCount++;
      }
    });

    const totalDebt = totalDebtCents / 100;
    const totalLimit = totalLimitCents / 100;
    const totalAvailable = Math.max(0, roundCurrency(totalLimit - totalDebt));
    const overallUtilization =
      totalLimit > 0 ? (totalDebt / totalLimit) * 100 : 0;

    return {
      totalDebt,
      totalLimit,
      totalAvailable,
      overallUtilization: Math.round(overallUtilization * 10) / 10,
      hasLimit: cardsWithLimitCount > 0,
    };
  }, [creditCards, balancesData, currency, exchangeRates]);

  // Consolidated Cashback across all cards (Phase 3B)
  const consolidatedCashback = useMemo(() => {
    let totalEstimated = 0;
    creditCards.forEach((card) => {
      const cfg = rewardsConfigs[card.id || card.name] || rewardsConfigs[card.name];
      const est = calculateEstimatedCashback({
        activeCard: card,
        transactions,
        config: cfg,
      });
      totalEstimated += est.totalEstimated;
    });

    const now = new Date();
    const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const curYear = String(now.getFullYear());

    let thisMonthConfirmed = 0;
    let ytdConfirmed = 0;

    cashbackRecords.forEach((r) => {
      const amt = Number(r.amount || 0);
      if (r.date.startsWith(curMonth)) thisMonthConfirmed += amt;
      if (r.date.startsWith(curYear)) ytdConfirmed += amt;
    });

    return {
      totalEstimated: Math.round(totalEstimated * 100) / 100,
      thisMonthConfirmed: Math.round(thisMonthConfirmed * 100) / 100,
      ytdConfirmed: Math.round(ytdConfirmed * 100) / 100,
    };
  }, [creditCards, rewardsConfigs, transactions, cashbackRecords]);

  // ─── Active Card Metrics ──────────────────────────────────────────────────
  const activeCardMetrics = useMemo(() => {
    if (!activeCard) return null;

    const bal =
      balancesData.balancesByName[activeCard.name] ??
      (Number(activeCard.openingBalance) || 0);
    const outstandingDebt = bal < 0 ? Math.round(Math.abs(bal) * 100) / 100 : 0;

    const limit = Number(activeCard.creditLimit || 0);
    const availableCredit = limit > 0 ? Math.max(0, limit - outstandingDebt) : 0;
    const utilizationPct =
      limit > 0 ? Math.round((outstandingDebt / limit) * 1000) / 10 : 0;

    // Filter statements for this card
    const cardStatements = statements
      .filter((s) => s.accountId === activeCard.id || s.accountId === activeCard.name)
      .sort((a, b) => new Date(b.statementDate).getTime() - new Date(a.statementDate).getTime());

    // Latest statement (prefer unsettled, else latest date)
    const latestStatement: CreditCardStatement | null =
      cardStatements.find(
        (s) =>
          !s.isSettled &&
          calculateStatementRemaining(s, creditCardPayments, creditCardAllocations) > 0
      ) || cardStatements[0] || null;

    const todayStr = formatLocalDate();
    const todayTime = dateKeyToUtcMs(todayStr);

    // Explicitly find any past-due unpaid statement for interest/overdue checks
    const overdueStatement: CreditCardStatement | null =
      cardStatements.find(
        (s) =>
          !s.isSettled &&
          calculateStatementRemaining(s, creditCardPayments, creditCardAllocations) > 0.005 &&
          dateKeyToUtcMs(s.dueDate) < todayTime
      ) || null;

    const statementRemaining = latestStatement
      ? calculateStatementRemaining(
          latestStatement,
          creditCardPayments,
          creditCardAllocations
        )
      : 0;

    const minimumRemaining = latestStatement
      ? calculateMinimumRemaining(
          latestStatement,
          creditCardPayments,
          creditCardAllocations
        )
      : 0;

    const overdueStatementRemaining = overdueStatement
      ? calculateStatementRemaining(
          overdueStatement,
          creditCardPayments,
          creditCardAllocations
        )
      : 0;

    const overdueMinimumRemaining = overdueStatement
      ? calculateMinimumRemaining(
          overdueStatement,
          creditCardPayments,
          creditCardAllocations
        )
      : 0;

    // Due date calculation
    let dueStatus: { label: string; tone: "overdue" | "today" | "soon" | "settled" | "none" } = {
      label: "No statement",
      tone: "none",
    };

    if (latestStatement) {
      if (latestStatement.isSettled || statementRemaining <= 0) {
        dueStatus = { label: "Settled", tone: "settled" };
      } else {
        const dueTime = dateKeyToUtcMs(latestStatement.dueDate);
        const diffDays = Math.round((dueTime - todayTime) / 86400000);

        if (diffDays < 0) {
          dueStatus = {
            label: `Overdue ${Math.abs(diffDays)}d`,
            tone: "overdue",
          };
        } else if (diffDays === 0) {
          dueStatus = { label: "Due Today", tone: "today" };
        } else {
          dueStatus = {
            label: `Due in ${diffDays}d`,
            tone: "soon",
          };
        }
      }
    }

    // New purchases strictly AFTER statement calendar closing date (local YYYY-MM-DD)
    const latestStmtKey = latestStatement ? getLocalDateKeyFromIso(latestStatement.statementDate) : null;
    const newPurchases: Transaction[] = transactions
      .filter((tx) => {
        if (tx.deleted_at || tx.type !== "Expense") return false;
        const matchesCard =
          tx.account_id === activeCard.id ||
          tx.account.trim().toLowerCase() === activeCard.name.trim().toLowerCase();
        if (!matchesCard) return false;

        if (!latestStmtKey) return true;
        return getLocalDateKeyFromIso(tx.date) > latestStmtKey;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const newPurchasesTotal = newPurchases.reduce(
      (sum, tx) => sum + Number(tx.amount || 0),
      0
    );

    // Card payment history (newest first)
    const cardPayments = creditCardPayments
      .filter((p) => p.accountId === activeCard.id || p.accountId === activeCard.name)
      .sort((a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime());

    return {
      outstandingDebt,
      creditLimit: limit,
      availableCredit,
      utilizationPct,
      latestStatement,
      statementRemaining,
      minimumRemaining,
      overdueStatement,
      overdueStatementRemaining,
      overdueMinimumRemaining,
      dueStatus,
      newPurchases,
      newPurchasesTotal: Math.round(newPurchasesTotal * 100) / 100,
      cardPayments,
    };
  }, [activeCard, balancesData, statements, creditCardPayments, creditCardAllocations, transactions]);

  // Active card interest & finance charge projections (only triggers on actual overdue statement)
  const interestProjection = useMemo(() => {
    if (!activeCard || !activeCardMetrics) return null;
    const targetStmt = activeCardMetrics.overdueStatement || activeCardMetrics.latestStatement;
    const targetRemaining = activeCardMetrics.overdueStatement
      ? activeCardMetrics.overdueStatementRemaining
      : activeCardMetrics.statementRemaining;
    const targetMin = activeCardMetrics.overdueStatement
      ? activeCardMetrics.overdueMinimumRemaining
      : activeCardMetrics.minimumRemaining;

    return calculateInterestProjection({
      activeCard,
      cardDebt: activeCardMetrics.outstandingDebt,
      latestStatement: targetStmt,
      statementRemaining: targetRemaining,
      minimumRemaining: targetMin,
    });
  }, [activeCard, activeCardMetrics]);

  // Reconcile actual bank finance charges & fees
  const handleReconcileFinanceCharge = useCallback(
    async (params: {
      card: Account;
      chargeType: FinanceChargeType;
      amount: number;
      date: string;
      note?: string;
    }) => {
      const { card, chargeType, amount, date, note } = params;
      const cleanAmount = roundCurrency(amount);

      const txPayload: Partial<Transaction> = {
        type: "Expense",
        amount: cleanAmount,
        account: card.name,
        account_id: isValidUuid(card.id) ? card.id : undefined,
        date,
        category: "Fees & Charges",
        credit_card_tx_type: chargeType === "interest" ? "interest" : "fee",
        note:
          note?.trim() ||
          (chargeType === "interest"
            ? `Finance charge / interest (${card.name})`
            : chargeType === "late_fee"
            ? `Late payment fee (${card.name})`
            : `Bank fee (${card.name})`),
      };

      const result = await addTransaction(txPayload);
      if (result.success) {
        const cardCur = card.currencyCode || currency;
        triggerToast(`Recorded ${cardCur} ${cleanAmount.toFixed(2)} bank charge on ${card.name}`);
        return { success: true };
      }
      return { success: false, error: result.error || "Failed to record finance charge." };
    },
    [addTransaction, currency, triggerToast]
  );

  // Tab switcher handler
  const handleSelectTab = (id: string) => {
    setSelectedCardId(id);
    setShowAllCharges(false);
    setShowAllRepayments(false);
    NativeHaptics.lightTick();
  };

  const openCashback = (tab: "record" | "rules") => {
    setCashbackModalTab(tab);
    setShowCashbackModal(true);
    NativeHaptics.lightTick();
  };

  return (
    <div className="p-3.5 sm:p-6 max-w-4xl mx-auto space-y-3.5 sm:space-y-5 pb-6 md:pb-8 animate-in fade-in duration-300">
      {/* ─── Header Navigation ────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <Link
            href="/hub"
            className="p-2 sm:p-2.5 bg-muted/60 hover:bg-muted rounded-xl sm:rounded-2xl text-foreground transition-colors shrink-0"
            aria-label="Back to Hub"
          >
            <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-foreground truncate">
              Credit Cards
            </h1>
          </div>
        </div>

        {activeCard && (
          <button
            type="button"
            onClick={() => {
              NativeHaptics.lightTick();
              setShowSettingsSheet(true);
            }}
            aria-label="Card Settings"
            className="p-2.5 bg-muted/60 hover:bg-muted rounded-xl sm:rounded-2xl text-foreground transition-colors shrink-0 cursor-pointer"
          >
            <Settings className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        )}
      </div>

      {creditCards.length === 0 ? (
        /* Empty State */
        <div className="text-center py-16 px-6 bg-card rounded-[2rem] border border-border/60 shadow-soft space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center mx-auto text-muted-foreground">
            <CreditCard className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-foreground">No Credit Cards Configured</h2>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              Add your credit cards under Profile → Manage Accounts to track credit limits, statement closing dates, and repayments.
            </p>
          </div>
          <Link
            href="/profile"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-primary text-primary-foreground text-xs font-bold shadow-soft transition-transform active:scale-95"
          >
            <span>Manage Accounts</span>
            <ChevronRight className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <>
          {/* ─── Card Switcher Pills (auto-hidden for single card) ─────────── */}
          {creditCards.length > 1 && (
            <div className="flex gap-2 overflow-x-auto hide-scrollbar pb-1">
              <button
                type="button"
                onClick={() => handleSelectTab("all")}
                className={cn(
                  "px-4 py-2 rounded-2xl text-xs font-bold transition-all shrink-0 cursor-pointer",
                  effectiveSelectedCardId === "all"
                    ? "bg-primary text-primary-foreground shadow-soft"
                    : "bg-muted text-muted-foreground hover:bg-border"
                )}
              >
                All Cards
              </button>
              {creditCards.map((card) => {
                const isSelected = (card.id || card.name) === effectiveSelectedCardId;
                const debt =
                  balancesData.balancesByName[card.name] < 0
                    ? Math.abs(balancesData.balancesByName[card.name])
                    : 0;
                const cCur = (card.currencyCode || currency).trim().toUpperCase();
                return (
                  <button
                    key={card.id || card.name}
                    type="button"
                    onClick={() => handleSelectTab(card.id || card.name)}
                    className={cn(
                      "px-4 py-2 rounded-2xl text-xs font-bold transition-all shrink-0 flex items-center gap-2 cursor-pointer",
                      isSelected
                        ? "bg-primary text-primary-foreground shadow-soft"
                        : "bg-muted text-muted-foreground hover:bg-border"
                    )}
                  >
                    <CreditCard className="w-3.5 h-3.5 opacity-80" />
                    <span>{card.name}</span>
                    {card.cardDetails?.cardLastFour && (
                      <span className="opacity-70 font-mono text-[10px]">
                        ••{card.cardDetails.cardLastFour}
                      </span>
                    )}
                    {debt > 0 && (
                      <span
                        className={cn(
                          "text-[10px] px-1.5 py-0.2 rounded-full whitespace-nowrap",
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-rose-500/20 text-rose-400"
                        )}
                      >
                        {cCur} {debt.toFixed(0)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* ─── Consolidated All Cards View ───────────────────────────────── */}
          {effectiveSelectedCardId === "all" ? (
            <ConsolidatedCardsView
              allReminders={allReminders}
              creditCards={creditCards}
              balancesByName={balancesData.balancesByName}
              consolidated={consolidated}
              consolidatedCashback={consolidatedCashback}
              currency={currency}
              accentColor={accentColor}
              onSelectCard={handleSelectTab}
              onPayCard={(id) => openCreditCardPayment(id)}
            />
          ) : activeCard && activeCardMetrics ? (
            /* ─── Individual Card Detail View (3 Clean Sections) ────────────── */
            <div className="space-y-4">
              {/* ═══ SECTION 1: All-in-One Card Hero + 2-Button Action Row ═══ */}
              <div className="space-y-2.5">
                <div
                  className="p-4 sm:p-6 rounded-[1.75rem] sm:rounded-[2.25rem] text-white shadow-heavy relative overflow-hidden space-y-4"
                  style={{
                    background:
                      activeCard.cardDetails?.cardColor ||
                      "linear-gradient(135deg, #1e293b 0%, #0f172a 100%)",
                  }}
                >
                  <div className="flex justify-between items-start gap-3 relative z-10">
                    <div className="min-w-0">
                      {showIssuerEyebrow && (
                        <span className="text-[10px] font-bold uppercase tracking-widest opacity-70 block truncate">
                          {activeCard.cardDetails?.issuer}
                        </span>
                      )}
                      <h2 className="text-xl sm:text-2xl font-black tracking-tight truncate">
                        {activeCard.name}
                      </h2>
                    </div>
                    <div className="w-9 h-6 rounded-md bg-amber-400/80 border border-amber-300 shadow-sm flex items-center justify-center shrink-0">
                      <div className="w-5 h-3.5 border border-black/30 rounded-[2px]" />
                    </div>
                  </div>

                  <div className="relative z-10 flex items-center justify-between font-mono text-xs tracking-wider opacity-80">
                    <span>•••• {activeCard.cardDetails?.cardLastFour || "0000"}</span>
                    <span>Closes day {activeCard.statementDay || 15}</span>
                  </div>

                  {/* 3 Metric Tiles — guaranteed single-line currency formatting */}
                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 pt-3 border-t border-white/10 relative z-10">
                    <div className="bg-black/30 backdrop-blur-md px-2 py-2 sm:p-3 rounded-xl sm:rounded-2xl min-w-0">
                      <span className="text-[9px] sm:text-[10px] uppercase font-bold text-gray-300 block">
                        Outstanding
                      </span>
                      <span className="inline-flex items-baseline gap-0.5 font-mono font-black text-[13px] sm:text-base text-rose-300 whitespace-nowrap tabular-nums tracking-tight mt-0.5">
                        <span className="text-[9px] sm:text-xs font-bold opacity-75">{cardCurrency}</span>
                        <span>{formatCompactMoney(activeCardMetrics.outstandingDebt)}</span>
                      </span>
                    </div>

                    <div className="bg-black/30 backdrop-blur-md px-2 py-2 sm:p-3 rounded-xl sm:rounded-2xl min-w-0">
                      <span className="text-[9px] sm:text-[10px] uppercase font-bold text-gray-300 block">
                        Available
                      </span>
                      <span className="inline-flex items-baseline gap-0.5 font-mono font-black text-[13px] sm:text-base text-emerald-300 whitespace-nowrap tabular-nums tracking-tight mt-0.5">
                        <span className="text-[9px] sm:text-xs font-bold opacity-75">{cardCurrency}</span>
                        <span>{formatCompactMoney(activeCardMetrics.availableCredit)}</span>
                      </span>
                    </div>

                    <div className="bg-black/30 backdrop-blur-md px-2 py-2 sm:p-3 rounded-xl sm:rounded-2xl min-w-0">
                      <span className="text-[9px] sm:text-[10px] uppercase font-bold text-gray-300 block">
                        Limit
                      </span>
                      <span className="inline-flex items-baseline gap-0.5 font-mono font-black text-[13px] sm:text-base text-gray-100 whitespace-nowrap tabular-nums tracking-tight mt-0.5">
                        <span className="text-[9px] sm:text-xs font-bold opacity-75">{cardCurrency}</span>
                        <span>{formatCompactMoney(activeCardMetrics.creditLimit)}</span>
                      </span>
                    </div>
                  </div>

                  {/* Integrated Slim Credit Utilization Bar */}
                  {activeCardMetrics.creditLimit > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-white/10 relative z-10">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-white/70 font-semibold">
                          Credit Utilization
                        </span>
                        <span
                          className={cn(
                            "font-mono font-bold",
                            activeCardMetrics.utilizationPct > 70
                              ? "text-rose-300"
                              : activeCardMetrics.utilizationPct > 30
                              ? "text-amber-300"
                              : "text-emerald-300"
                          )}
                        >
                          {activeCardMetrics.utilizationPct.toFixed(1)}% used
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-white/15 rounded-full overflow-hidden">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all duration-500",
                            activeCardMetrics.utilizationPct > 70
                              ? "bg-rose-400"
                              : activeCardMetrics.utilizationPct > 30
                              ? "bg-amber-400"
                              : "bg-emerald-400"
                          )}
                          style={{
                            width: `${Math.min(100, Math.max(activeCardMetrics.utilizationPct > 0 ? 2 : 0, activeCardMetrics.utilizationPct))}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Primary 2-Button Action Row */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => openCreditCardPayment(activeCard.id || activeCard.name)}
                    className="py-3 px-4 rounded-2xl text-xs font-bold text-white shadow-soft transition-all active:scale-[0.99] flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: accentColor || "#3b82f6" }}
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>Pay Card</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openCreditCardPayment({
                        cardId: activeCard.id || activeCard.name,
                        openStatementForm: true,
                      })
                    }
                    className="py-3 px-4 rounded-2xl text-xs font-bold bg-card border border-border/80 text-foreground hover:bg-muted/50 shadow-soft transition-all active:scale-[0.99] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-primary" />
                    <span>Record Statement</span>
                  </button>
                </div>
              </div>

              {/* ═══ SECTION 2: Compact Actionable Strips ═══ */}
              <div className="space-y-2.5">
                {/* 2A. Statement Cycle Strip */}
                {!activeCardMetrics.latestStatement ? (
                  <div className="px-4 py-3 bg-card rounded-2xl border border-border/60 shadow-soft flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                      <p className="text-xs font-medium text-muted-foreground truncate">
                        Statement closes on day {activeCard.statementDay || 15} · No statement recorded yet
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        NativeHaptics.lightTick();
                        openCreditCardPayment({
                          cardId: activeCard.id || activeCard.name,
                          openStatementForm: true,
                        });
                      }}
                      className="px-3 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold transition-colors shrink-0 cursor-pointer"
                    >
                      Record
                    </button>
                  </div>
                ) : (
                  (() => {
                    const stmt = activeCardMetrics.latestStatement;
                    const closing = Number(stmt.closingBalance || 0);
                    const remaining = activeCardMetrics.statementRemaining;
                    const paidAmount = Math.max(0, roundCurrency(closing - remaining));
                    const paidPct =
                      closing > 0 ? Math.min(100, Math.round((paidAmount / closing) * 100)) : 100;
                    const isOverdue = activeCardMetrics.dueStatus.tone === "overdue";
                    const isToday = activeCardMetrics.dueStatus.tone === "today";

                    return (
                      <div
                        className={cn(
                          "p-3.5 rounded-2xl border shadow-soft space-y-2.5",
                          isOverdue
                            ? "bg-rose-500/5 border-rose-500/30"
                            : isToday
                            ? "bg-amber-500/5 border-amber-500/30"
                            : "bg-card border-border/60"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-primary shrink-0" />
                            <div className="min-w-0">
                              <span className="text-xs font-bold text-foreground block truncate">
                                Statement {stmt.statementDate} · Due {stmt.dueDate}
                              </span>
                            </div>
                          </div>
                          <span
                            className={cn(
                              "text-[10px] font-black uppercase px-2 py-0.5 rounded-full shrink-0",
                              isOverdue && "bg-rose-500/15 text-rose-500",
                              isToday && "bg-amber-500/15 text-amber-600 dark:text-amber-400",
                              activeCardMetrics.dueStatus.tone === "soon" &&
                                "bg-blue-500/15 text-blue-600 dark:text-blue-400",
                              activeCardMetrics.dueStatus.tone === "settled" &&
                                "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            )}
                          >
                            {activeCardMetrics.dueStatus.label}
                          </span>
                        </div>

                        {/* Paid / Remaining progress bar */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-muted-foreground font-medium">
                              Closing{" "}
                              <span className="font-mono font-bold text-foreground">
                                {cardCurrency} {closing.toFixed(2)}
                              </span>
                              {activeCardMetrics.minimumRemaining > 0 && (
                                <> · Min {cardCurrency} {activeCardMetrics.minimumRemaining.toFixed(2)}</>
                              )}
                            </span>
                            <span
                              className={cn(
                                "font-mono font-black",
                                remaining > 0 ? "text-rose-500" : "text-emerald-500"
                              )}
                            >
                              {remaining > 0
                                ? `${cardCurrency} ${remaining.toFixed(2)} left`
                                : "Settled"}
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all duration-500",
                                remaining <= 0
                                  ? "bg-emerald-500"
                                  : isOverdue
                                  ? "bg-rose-500"
                                  : "bg-primary"
                              )}
                              style={{ width: `${paidPct}%` }}
                            />
                          </div>
                        </div>

                        {remaining > 0 && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => openCreditCardPayment(activeCard.id || activeCard.name)}
                              className={cn(
                                "px-3.5 py-1.5 rounded-xl text-xs font-bold text-white shadow-soft transition-all cursor-pointer",
                                isOverdue
                                  ? "bg-rose-600 hover:bg-rose-700"
                                  : "bg-primary hover:opacity-90"
                              )}
                            >
                              Settle Statement
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}

                {/* 2B. Compact Cashback Summary Row */}
                <div className="px-4 py-3 bg-card rounded-2xl border border-border/60 shadow-soft flex items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() => openCashback("record")}
                    className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-xl bg-purple-500/15 text-purple-500 flex items-center justify-center shrink-0">
                      <Gift className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-foreground">
                          Cashback
                        </span>
                        {estimatedCashback?.isCapped && (
                          <span className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-500">
                            Capped
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-muted-foreground font-mono block truncate">
                        Pending {cardCurrency} {(estimatedCashback?.totalEstimated ?? 0).toFixed(2)} · YTD +{cardCurrency}{" "}
                        {(confirmedCashback?.confirmedYTD ?? 0).toFixed(2)}
                      </span>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openCashback("rules")}
                      className="px-2.5 py-1.5 rounded-xl bg-muted/60 hover:bg-muted text-foreground text-[11px] font-bold transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <Sliders className="w-3 h-3 text-purple-500" />
                      <span>Rules</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openCashback("record")}
                      className="px-2.5 py-1.5 rounded-xl bg-purple-500/10 hover:bg-purple-500/20 text-purple-600 dark:text-purple-400 text-[11px] font-bold transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Credit</span>
                    </button>
                  </div>
                </div>

                {/* 2C. Conditional Overdue Interest Alert (hidden unless past-due unpaid statement exists) */}
                {interestProjection && interestProjection.isOverdue && interestProjection.unpaidBalance > 0 && (
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                        <div className="min-w-0 space-y-0.5">
                          <span className="text-xs font-bold text-amber-700 dark:text-amber-300 block">
                            Overdue Statement Accruing Interest ({interestProjection.apr.toFixed(1)}% p.a.)
                          </span>
                          <p className="text-[11px] text-amber-800/80 dark:text-amber-200/80">
                            {cardCurrency} {interestProjection.unpaidBalance.toFixed(2)} unpaid past due · Est.{" "}
                            {cardCurrency} {interestProjection.estimatedDailyCharge.toFixed(2)}/day
                            {interestProjection.potentialLateFee > 0
                              ? ` · Est. late fee ~${cardCurrency} ${interestProjection.potentialLateFee.toFixed(2)}`
                              : ""}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowFinanceChargeModal(true);
                          NativeHaptics.lightTick();
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-800 dark:text-amber-200 text-[11px] font-bold transition-colors shrink-0 cursor-pointer"
                      >
                        Reconcile Charge
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* ═══ SECTION 3: Unified Activity Card (Charges | Repayments) ═══ */}
              <div className="p-4 sm:p-5 bg-card rounded-3xl border border-border/60 shadow-soft space-y-3">
                <div className="flex items-center justify-between gap-2">
                  {/* Segmented Toggle */}
                  <div className="flex bg-muted p-0.5 rounded-xl text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => {
                        setActivityTab("charges");
                        NativeHaptics.lightTick();
                      }}
                      className={cn(
                        "px-3 py-1.5 rounded-lg transition-all cursor-pointer",
                        activityTab === "charges"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      Charges ({activeCardMetrics.newPurchases.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActivityTab("repayments");
                        NativeHaptics.lightTick();
                      }}
                      className={cn(
                        "px-3 py-1.5 rounded-lg transition-all cursor-pointer",
                        activityTab === "repayments"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      Repayments ({activeCardMetrics.cardPayments.length})
                    </button>
                  </div>

                  {activityTab === "charges" ? (
                    <span className="text-sm font-black text-foreground font-mono whitespace-nowrap">
                      {cardCurrency} {activeCardMetrics.newPurchasesTotal.toFixed(2)}
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-muted-foreground whitespace-nowrap">
                      {activeCardMetrics.cardPayments.length} total
                    </span>
                  )}
                </div>

                {activityTab === "charges" ? (
                  <>
                    <p className="text-[11px] text-muted-foreground">
                      {activeCardMetrics.latestStatement
                        ? `Charges since statement closed (${activeCardMetrics.latestStatement.statementDate})`
                        : activeCardMetrics.newPurchasesTotal > activeCardMetrics.outstandingDebt + 0.01
                        ? "All recorded card charges · past repayments already reduce Outstanding"
                        : "All recorded card charges"}
                    </p>

                    {activeCardMetrics.newPurchases.length === 0 ? (
                      <p className="text-xs text-muted-foreground py-4 text-center bg-muted/20 rounded-2xl">
                        {activeCardMetrics.latestStatement
                          ? "No unbilled charges since last statement."
                          : "No card charges recorded yet."}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {(showAllCharges
                          ? activeCardMetrics.newPurchases
                          : activeCardMetrics.newPurchases.slice(0, INITIAL_ACTIVITY_LIMIT)
                        ).map((tx) => (
                          <div
                            key={tx.id}
                            className="p-3 bg-muted/20 rounded-2xl flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <span className="font-bold text-foreground block truncate">
                                {tx.category || "General"}
                              </span>
                              <span className="text-[10px] text-muted-foreground block truncate">
                                {new Date(tx.date).toLocaleDateString()}
                                {tx.note ? ` · ${tx.note}` : ""}
                              </span>
                            </div>
                            <span className="font-mono font-bold text-rose-500 whitespace-nowrap shrink-0">
                              -{cardCurrency} {Number(tx.amount).toFixed(2)}
                            </span>
                          </div>
                        ))}

                        {activeCardMetrics.newPurchases.length > INITIAL_ACTIVITY_LIMIT && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowAllCharges((prev) => !prev);
                              NativeHaptics.lightTick();
                            }}
                            className="w-full py-2 rounded-xl bg-muted/40 hover:bg-muted text-xs font-bold text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center gap-1 cursor-pointer"
                          >
                            {showAllCharges ? (
                              <>
                                <ChevronUp className="w-3.5 h-3.5" />
                                <span>Show less</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-3.5 h-3.5" />
                                <span>
                                  Show all (+{activeCardMetrics.newPurchases.length - INITIAL_ACTIVITY_LIMIT} more charges)
                                </span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </>
                ) : activeCardMetrics.cardPayments.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4 text-center bg-muted/20 rounded-2xl">
                    No repayments recorded for this card yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {(showAllRepayments
                      ? activeCardMetrics.cardPayments
                      : activeCardMetrics.cardPayments.slice(0, INITIAL_ACTIVITY_LIMIT)
                    ).map((p) => {
                      const src = accountObjects.find(
                        (a) => a.id === p.sourceAccountId || a.name === p.sourceAccountId
                      );
                      return (
                        <div
                          key={p.id}
                          className="p-3 bg-muted/20 rounded-2xl flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-foreground truncate">
                                From {src?.name || "Bank Account"}
                              </span>
                              <span className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded bg-primary/10 text-primary">
                                {p.paymentType.replace("_", " ")}
                              </span>
                            </div>
                            <span className="text-[10px] text-muted-foreground block truncate">
                              {new Date(p.paymentDate).toLocaleDateString()}
                              {p.note ? ` · ${p.note}` : ""}
                            </span>
                          </div>
                          <span className="font-mono font-black text-emerald-500 whitespace-nowrap shrink-0">
                            +{cardCurrency} {Number(p.amount).toFixed(2)}
                          </span>
                        </div>
                      );
                    })}

                    {activeCardMetrics.cardPayments.length > INITIAL_ACTIVITY_LIMIT && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowAllRepayments((prev) => !prev);
                          NativeHaptics.lightTick();
                        }}
                        className="w-full py-2 rounded-xl bg-muted/40 hover:bg-muted text-xs font-bold text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center gap-1 cursor-pointer"
                      >
                        {showAllRepayments ? (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" />
                            <span>Show less</span>
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            <span>
                              Show all (+{activeCardMetrics.cardPayments.length - INITIAL_ACTIVITY_LIMIT} more repayments)
                            </span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </>
      )}

      {/* ─── Card Settings Bottom Sheet (⚙️) ───────────────────────────────── */}
      {showSettingsSheet && activeCard && (
        <CardSettingsSheet
          activeCard={activeCard}
          apr={interestProjection?.apr ?? 15}
          onClose={() => setShowSettingsSheet(false)}
          updateCreditCardDetails={updateCreditCardDetails}
          triggerToast={triggerToast}
          onOpenCashbackRules={() => openCashback("rules")}
          onOpenFinanceCharge={() => setShowFinanceChargeModal(true)}
        />
      )}

      {/* Credit Card Cashback Modal (Phase 3B) */}
      {showCashbackModal && activeCard && (
        <CreditCardCashbackModal
          isOpen={showCashbackModal}
          onClose={() => setShowCashbackModal(false)}
          card={activeCard}
          accountObjects={accountObjects}
          currency={currency}
          accentColor={accentColor}
          config={activeCardRewardsConfig}
          cashbackRecords={cashbackRecords}
          initialTab={cashbackModalTab}
          onSaveConfig={saveRewardsConfig}
          onRecordCashback={recordConfirmedCashback}
        />
      )}

      {/* Credit Card Finance Charge Reconciliation Modal (Phase 3C) */}
      {showFinanceChargeModal && activeCard && (
        <CreditCardFinanceChargeModal
          isOpen={showFinanceChargeModal}
          onClose={() => setShowFinanceChargeModal(false)}
          card={activeCard}
          currency={currency}
          accentColor={accentColor}
          onReconcile={handleReconcileFinanceCharge}
        />
      )}
    </div>
  );
}
