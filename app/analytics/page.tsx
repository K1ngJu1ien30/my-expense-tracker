"use client";

import React, { useState, useMemo } from "react";
import dynamic from "next/dynamic";
import { useAccounts, useAuthPrefs, useLedger } from "@/lib/context";
import { convertCurrencySafe } from "@/lib/balance";
import {
  Receipt,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  Store,
  Clock,
  RotateCcw,
} from "lucide-react";
import { AnimatePresence } from "framer-motion";
import CustomSelect from "@/components/CustomSelect";
import type { ReceiptMonth } from "@/lib/receiptData";
import { NativeHaptics } from "@/lib/haptics";
import { countsTowardVelocity } from "@/lib/velocity";
import { isPersonalExpense, isPersonalIncome } from "@/lib/sharedPools";
import { getCategoryColor } from "@/lib/utils";
import type { Transaction } from "@/lib/types";

const MonthlyReceiptModal = dynamic(() => import("@/components/MonthlyReceiptModal"), { ssr: false });
const CustomDateRangeModal = dynamic(() => import("@/components/CustomDateRangeModal"), { ssr: false });
const CategoryDonutChart = dynamic(() => import("@/components/analytics/CategoryDonutChart"), {
  ssr: false,
  loading: () => <div className="bg-card p-6 rounded-[2.5rem] h-[420px] animate-pulse border border-border/40" />,
});
const CashflowBarChart = dynamic(() => import("@/components/analytics/CashflowBarChart"), {
  ssr: false,
  loading: () => <div className="bg-card p-6 rounded-[2.5rem] h-[320px] animate-pulse border border-border/40" />,
});
const VelocityLineChart = dynamic(() => import("@/components/analytics/VelocityLineChart"), {
  ssr: false,
  loading: () => <div className="bg-card p-6 rounded-[2.5rem] h-[320px] animate-pulse border border-border/40" />,
});
const CompareTabSection = dynamic(() => import("@/components/analytics/CompareTabSection"), { ssr: false });
const HistoricReceiptsModal = dynamic(() => import("@/components/analytics/HistoricReceiptsModal"), { ssr: false });

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function AnalyticsPage() {
  const { accentColor, exchangeRates, currency, formatCurrency } = useAuthPrefs();
  const { transactions } = useLedger();
  const { accountObjects } = useAccounts();

  const accountCurrencyMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of accountObjects) {
      const code = a.currencyCode || currency;
      if (a.id) map.set(a.id, code);
      map.set(a.name.trim().toLowerCase(), code);
    }
    return map;
  }, [accountObjects, currency]);

  // Navigation & Filter state
  const [activeTab, setActiveTab] = useState<"overview" | "compare">("overview");
  const [timeFilter, setTimeFilter] = useState<"WEEK" | "MONTH" | "YEAR" | "CUSTOM">("MONTH");
  const [periodOffset, setPeriodOffset] = useState<number>(0);
  const [breakdownType, setBreakdownType] = useState<"expense" | "income">("expense");
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);

  // Custom Date Range state
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);

  // Compare Tab state
  const [comparePreset, setComparePreset] = useState<"MONTH" | "QUARTER" | "CUSTOM">("MONTH");
  const [comparePeriodAStart, setComparePeriodAStart] = useState<string>("");
  const [comparePeriodAEnd, setComparePeriodAEnd] = useState<string>("");
  const [comparePeriodBStart, setComparePeriodBStart] = useState<string>("");
  const [comparePeriodBEnd, setComparePeriodBEnd] = useState<string>("");
  const [isCompareAModalOpen, setIsCompareAModalOpen] = useState(false);
  const [isCompareBModalOpen, setIsCompareBModalOpen] = useState(false);

  // Monthly Receipts
  const [showReceipt, setShowReceipt] = useState(false);
  const [receiptTarget, setReceiptTarget] = useState<ReceiptMonth | undefined>(undefined);
  const [isHistoricModalOpen, setIsHistoricModalOpen] = useState(false);

  // Reset offset when switching filters
  const handleFilterChange = (filter: "WEEK" | "MONTH" | "YEAR" | "CUSTOM") => {
    setTimeFilter(filter);
    setPeriodOffset(0);
    NativeHaptics.lightTick();
  };

  // ─── Period Date Calculation ──────────────────────────────────────────────
  const { periodStart, periodEnd, periodLabel, prevPeriodStart, prevPeriodEnd } = useMemo(() => {
    const now = new Date();

    if (timeFilter === "WEEK") {
      // Calculate target week based on offset
      const targetDate = new Date(now);
      targetDate.setDate(targetDate.getDate() + periodOffset * 7);

      const dayOfWeek = targetDate.getDay() || 7; // Monday = 1
      const start = new Date(targetDate);
      start.setDate(targetDate.getDate() - dayOfWeek + 1);
      start.setHours(0, 0, 0, 0);

      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      end.setHours(23, 59, 59, 999);

      // Previous period matching (the week before)
      const prevStart = new Date(start);
      prevStart.setDate(prevStart.getDate() - 7);
      const prevEnd = new Date(end);
      prevEnd.setDate(prevEnd.getDate() - 7);

      const isCurrentWeek = periodOffset === 0;
      const startFmt = start.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const endFmt = end.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
      const label = isCurrentWeek ? `This Week (${startFmt} – ${endFmt})` : `${startFmt} – ${endFmt}`;

      return {
        periodStart: start,
        periodEnd: end,
        periodLabel: label,
        prevPeriodStart: prevStart,
        prevPeriodEnd: prevEnd,
      };
    }

    if (timeFilter === "MONTH") {
      const targetDate = new Date(now.getFullYear(), now.getMonth() + periodOffset, 1);
      const start = new Date(targetDate.getFullYear(), targetDate.getMonth(), 1, 0, 0, 0, 0);
      const end = new Date(targetDate.getFullYear(), targetDate.getMonth() + 1, 0, 23, 59, 59, 999);

      const prevStart = new Date(targetDate.getFullYear(), targetDate.getMonth() - 1, 1, 0, 0, 0, 0);
      const prevEnd = new Date(targetDate.getFullYear(), targetDate.getMonth(), 0, 23, 59, 59, 999);

      const label = `${MONTH_NAMES[targetDate.getMonth()]} ${targetDate.getFullYear()}`;

      return {
        periodStart: start,
        periodEnd: end,
        periodLabel: label,
        prevPeriodStart: prevStart,
        prevPeriodEnd: prevEnd,
      };
    }

    if (timeFilter === "YEAR") {
      const targetYear = now.getFullYear() + periodOffset;
      const start = new Date(targetYear, 0, 1, 0, 0, 0, 0);
      const end = new Date(targetYear, 11, 31, 23, 59, 59, 999);

      const prevStart = new Date(targetYear - 1, 0, 1, 0, 0, 0, 0);
      const prevEnd = new Date(targetYear - 1, 11, 31, 23, 59, 59, 999);

      return {
        periodStart: start,
        periodEnd: end,
        periodLabel: `${targetYear}`,
        prevPeriodStart: prevStart,
        prevPeriodEnd: prevEnd,
      };
    }

    // CUSTOM Range
    if (customStartDate && customEndDate) {
      const start = new Date(customStartDate + "T00:00:00");
      const end = new Date(customEndDate + "T23:59:59");
      const diffMs = end.getTime() - start.getTime();
      const prevEnd = new Date(start.getTime() - 1000);
      const prevStart = new Date(prevEnd.getTime() - diffMs);

      const startFmt = start.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const endFmt = end.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });

      return {
        periodStart: start,
        periodEnd: end,
        periodLabel: `${startFmt} – ${endFmt}`,
        prevPeriodStart: prevStart,
        prevPeriodEnd: prevEnd,
      };
    }

    // Fallback: Current month
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    return {
      periodStart: start,
      periodEnd: end,
      periodLabel: "Custom Range",
      prevPeriodStart: start,
      prevPeriodEnd: end,
    };
  }, [timeFilter, periodOffset, customStartDate, customEndDate]);

  // ─── Pre-parsed active transactions (single Date-parse pass) ─────────────
  // Avoids re-parsing `new Date(tx.date)` across 6 separate analytics memos.
  const parsedTransactions = useMemo(() => {
    const out: Array<{
      tx: Transaction;
      time: number;
      year: number;
      month: number;
      dayOfMonth: number;
      weekdayIdx: number; // 0=Mon .. 6=Sun
      amount: number;
    }> = [];
    for (const tx of transactions) {
      if (tx.deleted_at) continue;
      const d = new Date(tx.date);
      const time = d.getTime();
      if (isNaN(time)) continue;
      const srcCur =
        (tx.account_id ? accountCurrencyMap.get(tx.account_id) : undefined) ||
        accountCurrencyMap.get((tx.account || "").trim().toLowerCase()) ||
        currency;
      const conv = convertCurrencySafe(Number(tx.amount) || 0, srcCur, currency, {
        liveRates: exchangeRates,
      });
      if (!conv.isKnown) continue;
      const baseAmount = Math.round(conv.amount * 100) / 100;
      const day = d.getDay();
      out.push({
        tx: baseAmount === Number(tx.amount) ? tx : { ...tx, amount: baseAmount },
        time,
        year: d.getFullYear(),
        month: d.getMonth(),
        dayOfMonth: d.getDate(),
        weekdayIdx: day === 0 ? 6 : day - 1,
        amount: baseAmount,
      });
    }
    return out;
  }, [transactions, accountCurrencyMap, currency, exchangeRates]);

  // ─── Filtered Transactions (Current Period & Previous Period) ─────────────
  const { currentPeriodEntries, currentPeriodTxs, prevPeriodTxs } = useMemo(() => {
    const startMs = periodStart.getTime();
    const endMs = periodEnd.getTime();
    const prevStartMs = prevPeriodStart.getTime();
    const prevEndMs = prevPeriodEnd.getTime();

    const curEntries: typeof parsedTransactions = [];
    const cur: Transaction[] = [];
    const prev: Transaction[] = [];

    for (const entry of parsedTransactions) {
      if (entry.time >= startMs && entry.time <= endMs) {
        curEntries.push(entry);
        cur.push(entry.tx);
      } else if (entry.time >= prevStartMs && entry.time <= prevEndMs) {
        prev.push(entry.tx);
      }
    }

    return { currentPeriodEntries: curEntries, currentPeriodTxs: cur, prevPeriodTxs: prev };
  }, [parsedTransactions, periodStart, periodEnd, prevPeriodStart, prevPeriodEnd]);

  // ─── KPI Scorecard Computations ──────────────────────────────────────────
  const kpis = useMemo(() => {
    let totalExpenses = 0;
    let totalIncome = 0;
    let expenseCount = 0;
    let incomeCount = 0;

    currentPeriodTxs.forEach((tx) => {
      const amt = Number(tx.amount) || 0;
      if (isPersonalExpense(tx)) {
        totalExpenses += amt;
        expenseCount++;
      } else if (isPersonalIncome(tx)) {
        totalIncome += amt;
        incomeCount++;
      }
    });

    let prevTotalExpenses = 0;
    let prevTotalIncome = 0;
    prevPeriodTxs.forEach((tx) => {
      const amt = Number(tx.amount) || 0;
      if (isPersonalExpense(tx)) prevTotalExpenses += amt;
      else if (isPersonalIncome(tx)) prevTotalIncome += amt;
    });

    const netSavings = totalIncome - totalExpenses;
    const savingsRate = totalIncome > 0 ? Math.max(0, (netSavings / totalIncome) * 100) : 0;

    const expenseDiff = totalExpenses - prevTotalExpenses;
    const expensePctChange =
      prevTotalExpenses > 0 ? (expenseDiff / prevTotalExpenses) * 100 : null;

    const incomeDiff = totalIncome - prevTotalIncome;
    const incomePctChange =
      prevTotalIncome > 0 ? (incomeDiff / prevTotalIncome) * 100 : null;

    // Calculate days in period up to current date or period end
    const now = new Date();
    const effectiveEnd = periodEnd > now ? now : periodEnd;
    const daysElapsed = Math.max(
      1,
      Math.ceil((effectiveEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24))
    );
    const dailyAvgSpend = totalExpenses / daysElapsed;

    return {
      totalExpenses,
      expenseCount,
      totalIncome,
      incomeCount,
      netSavings,
      savingsRate,
      expensePctChange,
      incomePctChange,
      dailyAvgSpend,
      daysElapsed,
    };
  }, [currentPeriodTxs, prevPeriodTxs, periodStart, periodEnd]);

  // ─── Category Breakdown Data (Expense or Income) ─────────────────────────
  const breakdownData = useMemo(() => {
    const map: Record<string, { total: number; count: number; txs: Transaction[] }> = {};
    const targetType = breakdownType === "expense" ? "Expense" : "Income";

    currentPeriodTxs.forEach((tx) => {
      if (targetType === "Expense" ? !isPersonalExpense(tx) : !isPersonalIncome(tx)) return;
      let cat = tx.category || (targetType === "Income" ? "Income" : "General");
      if (tx.type === "Income") {
        if (tx.credit_card_tx_type === "cashback" || cat.toLowerCase().includes("statement credit")) {
          cat = "Card Statement Credit";
        } else if (tx.credit_card_tx_type === "refund") {
          cat = "Card Refund";
        }
      }
      const amt = Number(tx.amount) || 0;

      if (!map[cat]) map[cat] = { total: 0, count: 0, txs: [] };
      map[cat].total += amt;
      map[cat].count += 1;
      map[cat].txs.push(tx);
    });

    const grandTotal = Object.values(map).reduce((acc, c) => acc + c.total, 0);

    return Object.entries(map)
      .map(([name, data]) => ({
        name,
        value: data.total,
        count: data.count,
        percentage: grandTotal > 0 ? (data.total / grandTotal) * 100 : 0,
        color: getCategoryColor(name),
        currency,
        avg: data.count > 0 ? data.total / data.count : 0,
        topTxs: [...data.txs].sort((a, b) => Number(b.amount) - Number(a.amount)).slice(0, 3),
      }))
      .sort((a, b) => b.value - a.value);
  }, [currentPeriodTxs, breakdownType, currency]);

  const totalBreakdownAmount = useMemo(
    () => breakdownData.reduce((acc, curr) => acc + curr.value, 0),
    [breakdownData]
  );

  // ─── Top Merchants & Payees Leaderboard ──────────────────────────────────
  const topMerchants = useMemo(() => {
    const map: Record<string, { total: number; count: number; category: string }> = {};

    currentPeriodTxs.forEach((tx) => {
      if (!isPersonalExpense(tx)) return;
      const rawName = (tx.note || tx.category || "General").trim();
      // Clean merchant name
      const name = rawName.charAt(0).toUpperCase() + rawName.slice(1);
      const amt = Number(tx.amount) || 0;

      if (!map[name]) map[name] = { total: 0, count: 0, category: tx.category };
      map[name].total += amt;
      map[name].count += 1;
    });

    return Object.entries(map)
      .map(([name, data]) => ({
        name,
        total: data.total,
        count: data.count,
        category: data.category,
        pct: kpis.totalExpenses > 0 ? (data.total / kpis.totalExpenses) * 100 : 0,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);
  }, [currentPeriodTxs, kpis.totalExpenses]);

  // ─── Day of Week Spending Rhythm ─────────────────────────────────────────
  const weekdaySpending = useMemo(() => {
    const totals = [0, 0, 0, 0, 0, 0, 0]; // Mon..Sun
    let weekdayTotal = 0;
    let weekendTotal = 0;

    for (const entry of currentPeriodEntries) {
      if (!isPersonalExpense(entry.tx)) continue;
      totals[entry.weekdayIdx] += entry.amount;

      if (entry.weekdayIdx >= 5) weekendTotal += entry.amount;
      else weekdayTotal += entry.amount;
    }

    const maxVal = Math.max(...totals, 1);
    const data = WEEKDAY_NAMES.map((name, i) => ({
      name,
      amount: totals[i],
      pctOfMax: (totals[i] / maxVal) * 100,
    }));

    const totalSpent = weekdayTotal + weekendTotal;
    const weekendPct = totalSpent > 0 ? Math.round((weekendTotal / totalSpent) * 100) : 0;

    return { data, weekdayTotal, weekendTotal, weekendPct };
  }, [currentPeriodEntries]);

  // ─── Largest Single Purchases ────────────────────────────────────────────
  const largestPurchases = useMemo(() => {
    return currentPeriodTxs
      .filter((tx) => isPersonalExpense(tx))
      .sort((a, b) => Number(b.amount) - Number(a.amount))
      .slice(0, 4);
  }, [currentPeriodTxs]);

  // ─── Cash Flow Stacked Trends Chart ──────────────────────────────────────
  const stackedCashFlow = useMemo(() => {
    type CashFlowRow = { name: string } & Record<string, string | number>;
    const data: CashFlowRow[] = [];
    const map: Record<string, CashFlowRow> = {};
    const uniqueCats = new Set<string>();
    const shortMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    for (let i = currentPeriodEntries.length - 1; i >= 0; i--) {
      const entry = currentPeriodEntries[i];
      const t = entry.tx;
      if (!isPersonalExpense(t)) continue;

      const key =
        timeFilter === "YEAR"
          ? shortMonths[entry.month]
          : `${entry.month + 1}/${entry.dayOfMonth}`;

      if (!map[key]) {
        map[key] = { name: key, currency };
        data.push(map[key]);
      }
      uniqueCats.add(t.category);
      const prev =
        typeof map[key][t.category] === "number" ? (map[key][t.category] as number) : 0;
      map[key][t.category] = prev + entry.amount;
    }

    const categoriesArr = Array.from(uniqueCats);
    const colors = categoriesArr.map((cat) => getCategoryColor(cat));
    return { data, categories: categoriesArr, colors };
  }, [currentPeriodEntries, timeFilter, currency]);

  // ─── Velocity Projection (Month view) ────────────────────────────────────
  const velocityData = useMemo(() => {
    const now = new Date();
    const nowYear = now.getFullYear();
    const nowMonth = now.getMonth();
    const currentDay = now.getDate();
    const daysInMonth = new Date(nowYear, nowMonth + 1, 0).getDate();

    const dailySpend: Record<number, number> = {};
    let excludedTotal = 0;
    let excludedCount = 0;
    for (const entry of parsedTransactions) {
      if (entry.month !== nowMonth || entry.year !== nowYear) continue;
      if (!isPersonalExpense(entry.tx)) continue;
      if (countsTowardVelocity(entry.tx)) {
        dailySpend[entry.dayOfMonth] = (dailySpend[entry.dayOfMonth] || 0) + entry.amount;
      } else {
        excludedTotal += entry.amount;
        excludedCount += 1;
      }
    }

    let cumulative = 0;
    const data: { day: number; currency: string; actual?: number; projected?: number }[] = [];

    for (let d = 1; d <= daysInMonth; d++) {
      if (d <= currentDay) {
        cumulative += dailySpend[d] || 0;
        data.push({
          day: d,
          currency,
          actual: cumulative,
          projected: d === currentDay ? cumulative : undefined,
        });
      } else {
        data.push({ day: d, currency });
      }
    }

    const dailyAvg = currentDay > 0 ? cumulative / currentDay : 0;
    let projCumulative = cumulative;
    for (let d = currentDay + 1; d <= daysInMonth; d++) {
      projCumulative += dailyAvg;
      const existing = data[d - 1];
      if (existing) existing.projected = Math.round(projCumulative * 100) / 100;
    }
    const todayEntry = data[currentDay - 1];
    if (todayEntry) todayEntry.projected = cumulative;

    const projectedTotal = Math.round(dailyAvg * daysInMonth * 100) / 100;

    return {
      data,
      projectedTotal,
      dailyAvg,
      currentDay,
      daysInMonth,
      totalSoFar: cumulative,
      excludedTotal,
      excludedCount,
    };
  }, [parsedTransactions, currency]);

  // ─── Available Historic Months (computed lazily when modal is open) ──────
  const availableHistoricMonths = useMemo(() => {
    if (!isHistoricModalOpen) return [];

    const map = new Map<string, { year: number; month: number; total: number; count: number }>();
    const now = new Date();
    const nowYear = now.getFullYear();
    const nowMonth = now.getMonth();

    for (const entry of parsedTransactions) {
      if (!isPersonalExpense(entry.tx)) continue;
      if (entry.year > nowYear || (entry.year === nowYear && entry.month > nowMonth)) continue;

      const key = `${entry.year}-${entry.month}`;
      const prev = map.get(key) || { year: entry.year, month: entry.month, total: 0, count: 0 };
      prev.total += entry.amount;
      prev.count += 1;
      map.set(key, prev);
    }

    const list = Array.from(map.values()).sort((a, b) => {
      if (a.year !== b.year) return b.year - a.year;
      return b.month - a.month;
    });

    if (list.length > 0) return list;

    const fallbackList = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(nowYear, nowMonth - i, 1);
      fallbackList.push({
        year: d.getFullYear(),
        month: d.getMonth(),
        total: 0,
        count: 0,
      });
    }
    return fallbackList;
  }, [parsedTransactions, isHistoricModalOpen]);

  // Month selector options for quick jumping in Month mode
  const monthPickerOptions = useMemo(() => {
    const options = [];
    const now = new Date();
    for (let i = -12; i <= 3; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      options.push({
        value: String(i),
        label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`,
        badge: i === 0 ? "Current" : undefined,
      });
    }
    return options.reverse();
  }, []);

  // ─── Compare Tab Computations (only runs when Compare tab is active) ─────
  const comparisonData = useMemo(() => {
    if (activeTab !== "compare") {
      return {
        labelA: "Period A",
        labelB: "Period B",
        totalA: 0,
        totalB: 0,
        netDiff: 0,
        pctChange: 0,
        categoryRows: [] as Array<{ category: string; costA: number; costB: number; delta: number; pct: number }>,
      };
    }

    const now = new Date();
    let labelA = "Period A";
    let labelB = "Period B";
    let startA: Date;
    let endA: Date;
    let startB: Date;
    let endB: Date;

    if (comparePreset === "MONTH") {
      const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      labelA = prevMonth.toLocaleString("default", { month: "short", year: "numeric" });
      labelB = now.toLocaleString("default", { month: "short", year: "numeric" });

      startA = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      endA = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

      startB = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      endB = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    } else if (comparePreset === "QUARTER") {
      const q = Math.floor(now.getMonth() / 3);
      const prevQYear = q === 0 ? now.getFullYear() - 1 : now.getFullYear();
      const prevQ = q === 0 ? 3 : q - 1;

      labelA = `Q${prevQ + 1} ${prevQYear}`;
      labelB = `Q${q + 1} ${now.getFullYear()}`;

      startA = new Date(prevQYear, prevQ * 3, 1, 0, 0, 0, 0);
      endA = new Date(prevQYear, (prevQ + 1) * 3, 0, 23, 59, 59, 999);

      startB = new Date(now.getFullYear(), q * 3, 1, 0, 0, 0, 0);
      endB = new Date(now.getFullYear(), (q + 1) * 3, 0, 23, 59, 59, 999);
    } else {
      labelA = comparePeriodAStart && comparePeriodAEnd ? `${comparePeriodAStart} – ${comparePeriodAEnd}` : "Period A";
      labelB = comparePeriodBStart && comparePeriodBEnd ? `${comparePeriodBStart} – ${comparePeriodBEnd}` : "Period B";

      startA = comparePeriodAStart ? new Date(comparePeriodAStart + "T00:00:00") : new Date();
      endA = comparePeriodAEnd ? new Date(comparePeriodAEnd + "T23:59:59") : new Date();

      startB = comparePeriodBStart ? new Date(comparePeriodBStart + "T00:00:00") : new Date();
      endB = comparePeriodBEnd ? new Date(comparePeriodBEnd + "T23:59:59") : new Date();
    }

    const startAMs = startA.getTime();
    const endAMs = endA.getTime();
    const startBMs = startB.getTime();
    const endBMs = endB.getTime();

    const catMapA: Record<string, number> = {};
    const catMapB: Record<string, number> = {};
    let totalA = 0;
    let totalB = 0;

    for (const entry of parsedTransactions) {
      if (!isPersonalExpense(entry.tx)) continue;
      if (entry.time >= startAMs && entry.time <= endAMs) {
        catMapA[entry.tx.category] = (catMapA[entry.tx.category] || 0) + entry.amount;
        totalA += entry.amount;
      }
      if (entry.time >= startBMs && entry.time <= endBMs) {
        catMapB[entry.tx.category] = (catMapB[entry.tx.category] || 0) + entry.amount;
        totalB += entry.amount;
      }
    }

    const netDiff = totalB - totalA;
    const pctChange = totalA > 0 ? (netDiff / totalA) * 100 : 0;

    const allCats = Array.from(new Set([...Object.keys(catMapA), ...Object.keys(catMapB)]));
    const categoryRows = allCats
      .map((cat) => {
        const costA = catMapA[cat] || 0;
        const costB = catMapB[cat] || 0;
        const delta = costB - costA;
        const pct = costA > 0 ? (delta / costA) * 100 : costB > 0 ? 100 : 0;
        return { category: cat, costA, costB, delta, pct };
      })
      .sort((a, b) => b.delta - a.delta);

    return { labelA, labelB, totalA, totalB, netDiff, pctChange, categoryRows };
  }, [activeTab, parsedTransactions, comparePreset, comparePeriodAStart, comparePeriodAEnd, comparePeriodBStart, comparePeriodBEnd]);

  return (
    <div className="p-3.5 sm:p-6 animate-in fade-in duration-500 space-y-3.5 sm:space-y-6 pb-6 md:pb-8 relative min-h-[100dvh] overflow-x-hidden">
      {/* ─── Header & Top Tab Switcher ────────────────────────────────────── */}
      <div className="flex items-center justify-between pt-1 sm:pt-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold">Analytics</h1>
          <p className="text-[11px] sm:text-xs font-semibold text-muted-foreground mt-0.5">
            {activeTab === "overview" ? "Financial intelligence & breakdown" : "Period comparison & variance"}
          </p>
        </div>

        <div className="bg-card glass-chrome p-1 rounded-2xl border border-border/50 shadow-soft flex items-center gap-1">
          <button
            type="button"
            data-glass-segmented={activeTab === "overview" ? "true" : undefined}
            data-active={activeTab === "overview" ? "true" : undefined}
            onClick={() => {
              setActiveTab("overview");
              NativeHaptics.lightTick();
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${activeTab === "overview"
                ? "bg-foreground text-background shadow-sm glass-pill"
                : "text-muted-foreground hover:text-foreground"
              }`}
          >
            Overview
          </button>
          <button
            type="button"
            data-glass-segmented={activeTab === "compare" ? "true" : undefined}
            data-active={activeTab === "compare" ? "true" : undefined}
            onClick={() => {
              setActiveTab("compare");
              NativeHaptics.lightTick();
            }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${activeTab === "compare"
                ? "bg-foreground text-background shadow-sm glass-pill"
                : "text-muted-foreground hover:text-foreground"
              }`}
          >
            Compare
          </button>
        </div>
      </div>

      {activeTab === "overview" ? (
        <>
          {/* ─── Filter Pills ──────────────────────────────────────────────── */}
          <div className="bg-card glass-chrome p-1.5 rounded-full border border-border/50 shadow-soft flex items-center justify-between gap-1 overflow-x-auto hide-scrollbar">
            {(["WEEK", "MONTH", "YEAR", "CUSTOM"] as const).map((filter) => {
              const isSelected = timeFilter === filter;
              return (
                <button
                  key={filter}
                  type="button"
                  onClick={() => handleFilterChange(filter)}
                  className={`flex-1 min-w-[70px] py-2 px-3 rounded-full text-xs font-bold transition-all text-center select-none active:scale-95 ${isSelected
                      ? "bg-rose-500 text-white shadow-md font-black scale-[1.02]"
                      : "text-muted-foreground hover:text-foreground bg-transparent"
                    }`}
                >
                  {filter}
                </button>
              );
            })}
          </div>

          {/* ─── Period Navigation Toolbar ─────────────────────────────────── */}
          <div className="bg-card p-3.5 rounded-2xl border border-border/40 shadow-soft flex items-center justify-between gap-3">
            {timeFilter !== "CUSTOM" ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPeriodOffset((prev) => prev - 1);
                    NativeHaptics.lightTick();
                  }}
                  className="p-2 rounded-xl bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-all active:scale-95 shrink-0"
                  aria-label="Previous period"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <div className="text-center min-w-0 flex-1">
                  <p className="text-xs font-black text-foreground truncate">{periodLabel}</p>
                  {periodOffset !== 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPeriodOffset(0);
                        NativeHaptics.lightTick();
                      }}
                      className="text-[10px] font-bold text-rose-500 hover:underline flex items-center justify-center gap-1 mx-auto mt-0.5"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Back to Current
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {timeFilter === "MONTH" && (
                    <div className="w-32 hidden sm:block">
                      <CustomSelect
                        value={String(periodOffset)}
                        onChange={(val) => {
                          setPeriodOffset(Number(val));
                          NativeHaptics.lightTick();
                        }}
                        options={monthPickerOptions}
                        size="sm"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setPeriodOffset((prev) => prev + 1);
                      NativeHaptics.lightTick();
                    }}
                    className="p-2 rounded-xl bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-all active:scale-95 shrink-0"
                    aria-label="Next period"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </>
            ) : (
              <div className="w-full flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-500 shrink-0">
                    <CalendarIcon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">{periodLabel}</p>
                    <p className="text-[10px] text-muted-foreground font-semibold">Custom Range</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsCustomModalOpen(true)}
                  className="px-3 py-1.5 rounded-xl bg-primary/10 text-primary border border-primary/20 text-xs font-bold hover:bg-primary/20 transition-all shrink-0 active:scale-95"
                >
                  Change Dates
                </button>
              </div>
            )}
          </div>

          {/* ─── 4 KPI SCORECARDS ─────────────────────────────────────────── */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 lg:gap-4">
            {/* 1. Total Expenses */}
            <div className="bg-card p-3 sm:p-4 rounded-2xl sm:rounded-3xl border border-border/40 shadow-soft space-y-1.5 sm:space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                  Total Spent
                </span>
                <div className="p-1.5 rounded-xl bg-rose-500/10 text-rose-500">
                  <ArrowDownRight className="w-3.5 h-3.5" />
                </div>
              </div>
              <p className="text-base sm:text-lg font-black text-rose-500 tracking-tight leading-none tabular-nums">
                {formatCurrency(kpis.totalExpenses)}
              </p>
              <div className="flex items-center justify-between pt-1 text-[10px] font-semibold text-muted-foreground">
                <span>{kpis.expenseCount} transactions</span>
                {kpis.expensePctChange !== null && (
                  <span
                    className={`font-black ${kpis.expensePctChange > 0
                        ? "text-rose-500"
                        : kpis.expensePctChange < 0
                          ? "text-emerald-500"
                          : "text-muted-foreground"
                      }`}
                  >
                    {kpis.expensePctChange > 0 ? "↑" : "↓"}{" "}
                    {Math.abs(kpis.expensePctChange).toFixed(0)}%
                  </span>
                )}
              </div>
            </div>

            {/* 2. Total Income */}
            <div className="bg-card p-3 sm:p-4 rounded-2xl sm:rounded-3xl border border-border/40 shadow-soft space-y-1.5 sm:space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                  Income
                </span>
                <div className="p-1.5 rounded-xl bg-emerald-500/10 text-emerald-500">
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </div>
              </div>
              <p className="text-base sm:text-lg font-black text-emerald-500 tracking-tight leading-none tabular-nums">
                {formatCurrency(kpis.totalIncome)}
              </p>
              <div className="flex items-center justify-between pt-1 text-[10px] font-semibold text-muted-foreground">
                <span>{kpis.incomeCount} credits</span>
                {kpis.incomePctChange !== null && (
                  <span
                    className={`font-black ${kpis.incomePctChange >= 0 ? "text-emerald-500" : "text-rose-500"
                      }`}
                  >
                    {kpis.incomePctChange > 0 ? "↑" : "↓"}{" "}
                    {Math.abs(kpis.incomePctChange).toFixed(0)}%
                  </span>
                )}
              </div>
            </div>

            {/* 3. Net Savings */}
            <div className="bg-card p-3 sm:p-4 rounded-2xl sm:rounded-3xl border border-border/40 shadow-soft space-y-1.5 sm:space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                  Net Savings
                </span>
                <div className="p-1.5 rounded-xl bg-blue-500/10 text-blue-500">
                  <Wallet className="w-3.5 h-3.5" />
                </div>
              </div>
              <p
                className={`text-base sm:text-lg font-black tracking-tight leading-none tabular-nums ${kpis.netSavings >= 0 ? "text-emerald-500" : "text-rose-500"
                  }`}
              >
                {kpis.netSavings < 0 && "-"}
                {formatCurrency(Math.abs(kpis.netSavings))}
              </p>
              <div className="flex items-center justify-between pt-1 text-[10px] font-semibold text-muted-foreground">
                <span>Savings Rate</span>
                <span className="font-black text-foreground">
                  {kpis.savingsRate.toFixed(0)}%
                </span>
              </div>
            </div>

            {/* 4. Daily Average Spend */}
            <div className="bg-card p-3 sm:p-4 rounded-2xl sm:rounded-3xl border border-border/40 shadow-soft space-y-1.5 sm:space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                  Daily Pace
                </span>
                <div className="p-1.5 rounded-xl bg-amber-500/10 text-amber-500">
                  <Clock className="w-3.5 h-3.5" />
                </div>
              </div>
              <p className="text-base sm:text-lg font-black text-foreground tracking-tight leading-none tabular-nums">
                {formatCurrency(kpis.dailyAvgSpend)}
                <span className="text-xs font-semibold text-muted-foreground">/day</span>
              </p>
              <div className="flex items-center justify-between pt-1 text-[10px] font-semibold text-muted-foreground">
                <span>Active Period</span>
                <span className="font-black text-foreground">{kpis.daysElapsed} days</span>
              </div>
            </div>
          </div>

          {/* ─── Empty State ──────────────────────────────────────────────── */}
          {currentPeriodTxs.length === 0 && (
            <div className="bg-card rounded-3xl shadow-soft border border-border/40 p-8 text-center space-y-3">
              <p className="text-4xl">📊</p>
              <p className="font-bold text-foreground text-base">No activity in this period</p>
              <p className="text-xs text-muted-foreground font-medium max-w-xs mx-auto">
                No transactions recorded for {periodLabel}. Use the <strong>+</strong> button to add a record or navigate to another timeframe.
              </p>
            </div>
          )}

          {/* ─── Monthly Receipt Shortcuts ─────────────────────────────────── */}
          {transactions.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setReceiptTarget({ year: now.getFullYear(), month: now.getMonth() });
                  setShowReceipt(true);
                  NativeHaptics.lightTick();
                }}
                className="bg-card p-4 rounded-2xl shadow-soft border border-border/40 text-left active:scale-[0.98] transition-all hover:border-amber-500/30"
              >
                <div className="w-8 h-8 rounded-xl bg-amber-500/15 flex items-center justify-center mb-2">
                  <Receipt className="w-4 h-4 text-amber-500" />
                </div>
                <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  Receipt
                </p>
                <p className="text-sm font-bold text-foreground leading-tight mt-0.5">
                  This Month&apos;s Receipt
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsHistoricModalOpen(true);
                  NativeHaptics.lightTick();
                }}
                className="bg-card p-4 rounded-2xl shadow-soft border border-border/40 text-left active:scale-[0.98] transition-all hover:border-amber-500/30"
              >
                <div className="w-8 h-8 rounded-xl bg-amber-500/15 flex items-center justify-center mb-2">
                  <Receipt className="w-4 h-4 text-amber-500" />
                </div>
                <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  Archive
                </p>
                <p className="text-sm font-bold text-foreground leading-tight mt-0.5">
                  Historic Receipts
                </p>
              </button>
            </div>
          )}

          {showReceipt && (
            <MonthlyReceiptModal
              isOpen={showReceipt}
              onClose={() => setShowReceipt(false)}
              target={receiptTarget}
            />
          )}

          {/* ─── EXPENSE & INCOME BREAKDOWN (DONUT + DEEP DIVE) ─────────────── */}
          <CategoryDonutChart
            breakdownType={breakdownType}
            setBreakdownType={setBreakdownType}
            totalBreakdownAmount={totalBreakdownAmount}
            breakdownData={breakdownData}
            expandedCategory={expandedCategory}
            setExpandedCategory={setExpandedCategory}
            periodOffset={periodOffset}
            timeFilter={timeFilter}
            onJumpToCurrent={() => {
              setPeriodOffset(0);
              if (timeFilter === "CUSTOM") setTimeFilter("MONTH");
              NativeHaptics.lightTick();
            }}
            formatCurrency={formatCurrency}
          />

          {/* ─── TOP MERCHANTS LEADERBOARD ─────────────────────────────────── */}
          {topMerchants.length > 0 && (
            <div className="bg-card p-6 rounded-[2.5rem] shadow-soft border border-border/40 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 rounded-2xl bg-amber-500/10 text-amber-500">
                    <Store className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-black text-foreground text-base">Top Spending Destinations</h3>
                    <p className="text-[11px] font-semibold text-muted-foreground">Where your money went most</p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                {topMerchants.map((m, idx) => (
                  <div
                    key={m.name}
                    className="p-3.5 rounded-2xl bg-muted/30 border border-border/40 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-muted flex items-center justify-center font-black text-xs text-muted-foreground shrink-0">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="font-bold text-foreground text-xs truncate">{m.name}</p>
                        <p className="text-[10px] text-muted-foreground font-semibold">
                          {m.count} purchase{m.count > 1 ? "s" : ""} • {m.category}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="font-black text-foreground text-xs">
                        {formatCurrency(m.total)}
                      </p>
                      <p className="text-[10px] font-bold text-rose-500">
                        {m.pct.toFixed(1)}% of expenses
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ─── DAY OF THE WEEK SPENDING RHYTHM ────────────────────────────── */}
          {kpis.totalExpenses > 0 && (
            <div className="bg-card p-6 rounded-[2.5rem] shadow-soft border border-border/40 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-black text-foreground text-base">Spending Rhythm</h3>
                  <p className="text-[11px] font-semibold text-muted-foreground">Daily spending habits</p>
                </div>
                <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-500 border border-rose-500/20">
                  {weekdaySpending.weekendPct}% on Weekends
                </span>
              </div>

              <div className="grid grid-cols-7 gap-1.5 pt-2">
                {weekdaySpending.data.map((day) => (
                  <div key={day.name} className="flex flex-col items-center gap-2">
                    <div className="w-full h-24 bg-muted/40 rounded-xl flex items-end p-1 overflow-hidden relative">
                      <div
                        className="w-full rounded-lg bg-rose-500 transition-all duration-500"
                        style={{ height: `${Math.max(8, day.pctOfMax)}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-black uppercase text-muted-foreground">
                      {day.name}
                    </span>
                    <span className="text-[9px] font-bold text-foreground truncate w-full text-center">
                      {currency}{Math.round(day.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ─── LARGEST SINGLE PURCHASES ──────────────────────────────────── */}
          {largestPurchases.length > 0 && (
            <div className="bg-card p-6 rounded-[2.5rem] shadow-soft border border-border/40 space-y-4">
              <div>
                <h3 className="font-black text-foreground text-base">Biggest Purchases</h3>
                <p className="text-[11px] font-semibold text-muted-foreground">Highest ticket items logged</p>
              </div>

              <div className="space-y-2">
                {largestPurchases.map((tx) => (
                  <div
                    key={tx.id}
                    className="p-3.5 rounded-2xl bg-muted/20 border border-border/30 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">
                        {tx.note || tx.category}
                      </p>
                      <p className="text-[10px] text-muted-foreground font-semibold mt-0.5">
                        {new Date(tx.date).toLocaleDateString()} • {tx.account}
                      </p>
                    </div>

                    <span className="text-sm font-black text-rose-500 shrink-0">
                      -{formatCurrency(Number(tx.amount))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ─── CASH FLOW TRENDS (Stacked Bar Chart) ──────────────────────── */}
          <CashflowBarChart
            data={stackedCashFlow.data}
            categories={stackedCashFlow.categories}
            colors={stackedCashFlow.colors}
          />

          {/* ─── VELOCITY PROJECTION CHART (Current Month Only) ────────────── */}
          {timeFilter === "MONTH" && periodOffset === 0 && velocityData.totalSoFar > 0 && (
            <VelocityLineChart
              currency={currency}
              accentColor={accentColor}
              dailyAvg={velocityData.dailyAvg}
              projectedTotal={velocityData.projectedTotal}
              data={velocityData.data}
              formatCurrency={formatCurrency}
            />
          )}
        </>
      ) : (
        /* ─── COMPARE TAB VIEW ─────────────────────────────────────────────── */
        <CompareTabSection
          comparePreset={comparePreset}
          setComparePreset={setComparePreset}
          comparisonData={comparisonData}
          onOpenCompareAModal={() => setIsCompareAModalOpen(true)}
          onOpenCompareBModal={() => setIsCompareBModalOpen(true)}
          formatCurrency={formatCurrency}
        />
      )}

      {/* Custom Date Range Modals */}
      {isCustomModalOpen && (
        <CustomDateRangeModal
          isOpen={isCustomModalOpen}
          startDate={customStartDate}
          endDate={customEndDate}
          onClose={() => setIsCustomModalOpen(false)}
          onApply={(start, end) => {
            setCustomStartDate(start);
            setCustomEndDate(end);
            setIsCustomModalOpen(false);
          }}
        />
      )}

      {isCompareAModalOpen && (
        <CustomDateRangeModal
          isOpen={isCompareAModalOpen}
          startDate={comparePeriodAStart}
          endDate={comparePeriodAEnd}
          onClose={() => setIsCompareAModalOpen(false)}
          onApply={(start, end) => {
            setComparePeriodAStart(start);
            setComparePeriodAEnd(end);
            setIsCompareAModalOpen(false);
          }}
        />
      )}

      {isCompareBModalOpen && (
        <CustomDateRangeModal
          isOpen={isCompareBModalOpen}
          startDate={comparePeriodBStart}
          endDate={comparePeriodBEnd}
          onClose={() => setIsCompareBModalOpen(false)}
          onApply={(start, end) => {
            setComparePeriodBStart(start);
            setComparePeriodBEnd(end);
            setIsCompareBModalOpen(false);
          }}
        />
      )}

      {/* Historic Receipts Selection Modal */}
      <AnimatePresence>
        {isHistoricModalOpen && (
          <HistoricReceiptsModal
            availableHistoricMonths={availableHistoricMonths}
            onSelectMonth={(year, month) => {
              setIsHistoricModalOpen(false);
              setReceiptTarget({ year, month });
              setShowReceipt(true);
            }}
            onClose={() => setIsHistoricModalOpen(false)}
            formatCurrency={formatCurrency}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
