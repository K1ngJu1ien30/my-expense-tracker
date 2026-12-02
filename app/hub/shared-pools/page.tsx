"use client";

import { useState, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Plus,
  Users,
  Check,
  Clock,
  CreditCard,
  ShieldCheck,
  Calendar,
  TrendingUp,
  RotateCcw,
  Trash2,
  Edit3,
  ChevronDown,
  ChevronUp,
  X,
  AlertTriangle,
  ArrowRightLeft,
} from "lucide-react";
import Link from "next/link";
import { useAppData } from "@/lib/context";
import { NativeHaptics } from "@/lib/haptics";
import CustomSelect from "@/components/CustomSelect";
import CustomDatePicker from "@/components/CustomDatePicker";
import {
  computeCycleSplitCents,
  computeNextBillingDate,
  computePoolSchedulePreview,
  hasActivePoolReserve,
} from "@/lib/sharedPools";
import { convertCurrencySafe } from "@/lib/balance";
import { formatLocalDate, isValidUuid, roundCurrency } from "@/lib/utils";
import type { PoolFundingMode, SharedPool, SharedPoolMember } from "@/lib/types";

type TabType = "active" | "completed";

export default function SharedPoolsPage() {
  const {
    accountObjects,
    categories,
    currency,
    exchangeRates,
    accentColor,
    formatCurrency,
    triggerToast,
    confirmAction,
    openCreditCardPayment,
    addTransaction,
    isSharedPoolsEnabled,
    sharedPools,
    sharedPoolMembers,
    sharedPoolCycles,
    createSharedPool,
    recordPoolMemberPayment,
    recordPoolSelfPrefund,
    logSharedPoolCycle,
    undoLastSharedPoolCycle,
    updateSharedPoolSettings,
    deleteSharedPool,
  } = useAppData();

  const [activeTab, setActiveTab] = useState<TabType>("active");
  const [expandedHistoryPoolIds, setExpandedHistoryPoolIds] = useState<Record<string, boolean>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Account lookups
  const activeAccounts = useMemo(
    () => accountObjects.filter((a) => !a.isArchived),
    [accountObjects]
  );
  const liquidAccounts = useMemo(
    () =>
      activeAccounts.filter(
        (a) => a.kind !== "credit_card" && a.kind !== "investment"
      ),
    [activeAccounts]
  );
  const accountById = useMemo(() => {
    const map = new Map<string, (typeof accountObjects)[number]>();
    for (const a of accountObjects) {
      if (a.id) map.set(a.id, a);
    }
    return map;
  }, [accountObjects]);

  // Pool filter
  const activePools = useMemo(
    () => sharedPools.filter((p) => p.status !== "completed"),
    [sharedPools]
  );
  const completedPools = useMemo(
    () => sharedPools.filter((p) => p.status === "completed"),
    [sharedPools]
  );
  const displayedPools = activeTab === "active" ? activePools : completedPools;

  // Global reserve summary (multi-currency safe, includes completed pools with residual reserves)
  const reservePools = useMemo(
    () => sharedPools.filter(hasActivePoolReserve),
    [sharedPools]
  );
  const summaryStats = useMemo(() => {
    let friendsReserveCents = 0;
    let userPrefundCents = 0;
    for (const p of reservePools) {
      const poolCur = accountById.get(p.holdingAccountId)?.currencyCode || currency;
      const friendsAmt = Number(p.friendsReserveBalance || 0);
      const userAmt = Number(p.userPrefundBalance || 0);
      if (friendsAmt > 0) {
        const conv = convertCurrencySafe(friendsAmt, poolCur, currency, {
          liveRates: exchangeRates,
        });
        if (conv.isKnown) friendsReserveCents += Math.round(conv.amount * 100);
      }
      if (userAmt > 0) {
        const conv = convertCurrencySafe(userAmt, poolCur, currency, {
          liveRates: exchangeRates,
        });
        if (conv.isKnown) userPrefundCents += Math.round(conv.amount * 100);
      }
    }
    return {
      friendsReserve: friendsReserveCents / 100,
      userPrefund: userPrefundCents / 100,
      totalReserved: (friendsReserveCents + userPrefundCents) / 100,
    };
  }, [reservePools, accountById, currency, exchangeRates]);

  // ─── Create Pool Modal State ───────────────────────────────────────────────
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [poolName, setPoolName] = useState("");
  const [poolCategory, setPoolCategory] = useState(() =>
    categories.find((c) => c.toLowerCase().includes("sub")) || categories[0] || "Subs"
  );
  const [holdingAccountId, setHoldingAccountId] = useState("");
  const [billingAccountId, setBillingAccountId] = useState("");
  const [fundingMode, setFundingMode] = useState<PoolFundingMode>("full_prefund");
  const [cycleCost, setCycleCost] = useState("27.90");
  const [cyclesTotal, setCyclesTotal] = useState("12");
  const [billingDay, setBillingDay] = useState("1");
  const [totalMembers, setTotalMembers] = useState("4");
  const [userSlots, setUserSlots] = useState("1");
  const [friendInputs, setFriendInputs] = useState<Array<{ name: string; slots: number }>>([
    { name: "Friend 1", slots: 1 },
    { name: "Friend 2", slots: 1 },
    { name: "Friend 3", slots: 1 },
  ]);

  const syncFriendListSize = (nextTotalStr: string, nextUserStr: string) => {
    const t = Math.max(2, Math.floor(Number(nextTotalStr) || 4));
    const u = Math.min(t - 1, Math.max(1, Math.floor(Number(nextUserStr) || 1)));
    const friendSlotsNeeded = t - u;
    setFriendInputs((prev) => {
      const next: Array<{ name: string; slots: number }> = [];
      let remaining = friendSlotsNeeded;
      for (let i = 0; i < prev.length && remaining > 0; i++) {
        const s = Math.min(remaining, Math.max(1, prev[i].slots));
        next.push({ name: prev[i].name, slots: s });
        remaining -= s;
      }
      while (remaining > 0) {
        next.push({ name: `Friend ${next.length + 1}`, slots: 1 });
        remaining -= 1;
      }
      return next;
    });
  };

  const openCreateModal = () => {
    const defaultHolding = liquidAccounts.find((a) => isValidUuid(a.id))?.id || "";
    const defaultBilling =
      activeAccounts.find((a) => a.kind === "credit_card" && isValidUuid(a.id))?.id ||
      defaultHolding;
    setHoldingAccountId(defaultHolding);
    setBillingAccountId(defaultBilling);
    setPoolName("");
    setCycleCost("27.90");
    setCyclesTotal("12");
    setBillingDay("1");
    setTotalMembers("4");
    setUserSlots("1");
    setFundingMode("full_prefund");
    setFriendInputs([
      { name: "Friend 1", slots: 1 },
      { name: "Friend 2", slots: 1 },
      { name: "Friend 3", slots: 1 },
    ]);
    setShowCreateModal(true);
    NativeHaptics.lightTick();
  };

  const createPreview = useMemo(() => {
    return computePoolSchedulePreview({
      totalCycleCost: Number(cycleCost) || 0,
      totalMembers: Math.max(2, Math.floor(Number(totalMembers) || 2)),
      userSlots: Math.max(1, Math.floor(Number(userSlots) || 1)),
      cyclesTotal: Math.max(1, Math.floor(Number(cyclesTotal) || 12)),
    });
  }, [cycleCost, totalMembers, userSlots, cyclesTotal]);

  const handleCreateSubmit = async () => {
    if (busyKey) return;
    setBusyKey("create-pool");
    try {
      const res = await createSharedPool({
        name: poolName,
        category: poolCategory,
        holdingAccountId,
        billingAccountId,
        fundingMode,
        totalCycleCost: Number(cycleCost),
        totalMembers: Number(totalMembers),
        userSlots: Number(userSlots),
        cyclesTotal: Number(cyclesTotal),
        billingDay: Number(billingDay),
        friends: friendInputs,
      });
      if (res.success) {
        NativeHaptics.successMedium();
        setShowCreateModal(false);
      } else {
        NativeHaptics.errorShake();
        triggerToast(`⚠️ ${res.error || "Failed to create pool"}`);
      }
    } finally {
      setBusyKey(null);
    }
  };

  // ─── Action Modals (Mark Paid, Fund My Share, Log Cycle, Edit Cost) ────────
  const opIdRef = useRef<string | null>(null);

  // 1. Mark Friend Paid Modal
  const [depositModal, setDepositModal] = useState<{
    pool: SharedPool;
    member: SharedPoolMember;
    amount: string;
    date: string;
    note: string;
  } | null>(null);

  const openDepositModal = (pool: SharedPool, member: SharedPoolMember) => {
    const remaining = Math.max(0, roundCurrency(member.expectedAmount - member.paidAmount));
    opIdRef.current = crypto.randomUUID();
    setDepositModal({
      pool,
      member,
      amount: (remaining > 0 ? remaining : member.expectedAmount).toFixed(2),
      date: formatLocalDate(),
      note: "",
    });
    NativeHaptics.lightTick();
  };

  const handleConfirmDeposit = async () => {
    if (!depositModal || busyKey) return;
    setBusyKey(`deposit-${depositModal.member.id}`);
    try {
      const opId = opIdRef.current || crypto.randomUUID();
      opIdRef.current = opId;
      const res = await recordPoolMemberPayment({
        poolId: depositModal.pool.id,
        memberId: depositModal.member.id,
        amount: Number(depositModal.amount),
        paymentDate: depositModal.date,
        note: depositModal.note,
        operationId: opId,
      });
      if (res.success) {
        opIdRef.current = null;
        NativeHaptics.successMedium();
        triggerToast(`Recorded ${depositModal.member.memberName}'s deposit!`);
        setDepositModal(null);
      } else {
        NativeHaptics.errorShake();
        triggerToast(`❌ ${res.error || "Failed to record deposit"}`);
      }
    } finally {
      setBusyKey(null);
    }
  };

  // 2. Fund My Share Modal
  const [prefundModal, setPrefundModal] = useState<{
    pool: SharedPool;
    sourceAccountId: string;
    amount: string;
    date: string;
    note: string;
  } | null>(null);

  const openPrefundModal = (pool: SharedPool, selfMember?: SharedPoolMember) => {
    const holdingAcc = accountById.get(pool.holdingAccountId);
    const holdingCur = (holdingAcc?.currencyCode || currency).trim().toUpperCase();
    const matchingLiquid = liquidAccounts.filter(
      (a) =>
        isValidUuid(a.id) &&
        (a.currencyCode || currency).trim().toUpperCase() === holdingCur
    );
    const defaultSource =
      matchingLiquid.find((a) => a.id !== pool.holdingAccountId)?.id ||
      pool.holdingAccountId;

    const preview = computePoolSchedulePreview({
      totalCycleCost: pool.totalCycleCost,
      totalMembers: pool.totalMembers,
      userSlots: pool.userSlots,
      cyclesTotal: pool.cyclesTotal,
    });
    const expectedSelf = selfMember?.expectedAmount ?? preview.userAnnualTotalCents / 100;
    const paidSelf = selfMember?.paidAmount ?? pool.userPrefundBalance;
    const remaining = Math.max(0, roundCurrency(expectedSelf - paidSelf));

    opIdRef.current = crypto.randomUUID();
    setPrefundModal({
      pool,
      sourceAccountId: defaultSource,
      amount: (remaining > 0 ? remaining : expectedSelf).toFixed(2),
      date: formatLocalDate(),
      note: "",
    });
    NativeHaptics.lightTick();
  };

  const handleConfirmPrefund = async () => {
    if (!prefundModal || busyKey) return;
    setBusyKey(`prefund-${prefundModal.pool.id}`);
    try {
      const opId = opIdRef.current || crypto.randomUUID();
      opIdRef.current = opId;
      const res = await recordPoolSelfPrefund({
        poolId: prefundModal.pool.id,
        sourceAccountId: prefundModal.sourceAccountId,
        amount: Number(prefundModal.amount),
        paymentDate: prefundModal.date,
        note: prefundModal.note,
        operationId: opId,
      });
      if (res.success) {
        opIdRef.current = null;
        NativeHaptics.successMedium();
        triggerToast("My share pre-funded!");
        setPrefundModal(null);
      } else {
        NativeHaptics.errorShake();
        triggerToast(`❌ ${res.error || "Failed to pre-fund"}`);
      }
    } finally {
      setBusyKey(null);
    }
  };

  // 3. Log Monthly Cycle Modal
  const [cycleModal, setCycleModal] = useState<{
    pool: SharedPool;
    date: string;
    overrideCost: string;
    note: string;
  } | null>(null);

  const openCycleModal = (pool: SharedPool) => {
    opIdRef.current = crypto.randomUUID();
    setCycleModal({
      pool,
      date: formatLocalDate(),
      overrideCost: pool.totalCycleCost.toFixed(2),
      note: "",
    });
    NativeHaptics.lightTick();
  };

  const cycleModalSplit = useMemo(() => {
    if (!cycleModal) return null;
    const p = cycleModal.pool;
    const costCents = Math.round((Number(cycleModal.overrideCost) || p.totalCycleCost) * 100);
    return computeCycleSplitCents({
      cycleNumber: p.cyclesCompleted + 1,
      cyclesTotal: p.cyclesTotal,
      cycleCostCents: costCents,
      userSlots: p.userSlots,
      totalMembers: p.totalMembers,
      friendsReserveCents: Math.round(p.friendsReserveBalance * 100),
      userPrefundCents: Math.round(p.userPrefundBalance * 100),
    });
  }, [cycleModal]);

  const handleConfirmCycle = async () => {
    if (!cycleModal || busyKey) return;
    setBusyKey(`cycle-${cycleModal.pool.id}`);
    try {
      const opId = opIdRef.current || crypto.randomUUID();
      opIdRef.current = opId;
      const parsedCost = Number(cycleModal.overrideCost);
      const override =
        Number.isFinite(parsedCost) &&
          parsedCost > 0 &&
          Math.abs(parsedCost - cycleModal.pool.totalCycleCost) > 0.001
          ? parsedCost
          : null;

      const res = await logSharedPoolCycle({
        poolId: cycleModal.pool.id,
        billingDate: cycleModal.date,
        overrideCost: override,
        note: cycleModal.note,
        operationId: opId,
      });
      if (res.success) {
        opIdRef.current = null;
        NativeHaptics.successMedium();
        triggerToast(
          `Logged Cycle ${cycleModal.pool.cyclesCompleted + 1}/${cycleModal.pool.cyclesTotal}!`
        );
        setCycleModal(null);
      } else {
        NativeHaptics.errorShake();
        triggerToast(`❌ ${res.error || "Failed to log billing cycle"}`);
      }
    } finally {
      setBusyKey(null);
    }
  };

  // 4. Edit Pool Settings Modal (Name, Category, Recurring Billing Day, Cycle Cost)
  const [editPoolModal, setEditPoolModal] = useState<{
    pool: SharedPool;
    name: string;
    category: string;
    billingDay: string;
    newCost: string;
    adjustExpectations: boolean;
  } | null>(null);

  const handleConfirmEditPool = async () => {
    if (!editPoolModal || busyKey) return;
    setBusyKey(`edit-pool-${editPoolModal.pool.id}`);
    try {
      const res = await updateSharedPoolSettings({
        poolId: editPoolModal.pool.id,
        name: editPoolModal.name,
        category: editPoolModal.category,
        billingDay: Number(editPoolModal.billingDay),
        newCycleCost: Number(editPoolModal.newCost),
        adjustMemberExpectations: editPoolModal.adjustExpectations,
      });
      if (res.success) {
        NativeHaptics.successMedium();
        triggerToast("Updated pool settings!");
        setEditPoolModal(null);
      } else {
        NativeHaptics.errorShake();
        triggerToast(`❌ ${res.error || "Failed to update pool"}`);
      }
    } finally {
      setBusyKey(null);
    }
  };

  // 5. Two-Mode Delete Modal (for pools with recorded deposits/cycles)
  const [deletePoolModal, setDeletePoolModal] = useState<{
    pool: SharedPool;
    mode: "reverse_all" | "keep_history";
    paidMembersCount: number;
  } | null>(null);

  const handleConfirmDeleteWithActivity = async () => {
    if (!deletePoolModal || busyKey) return;
    setBusyKey(`delete-${deletePoolModal.pool.id}`);
    try {
      const res = await deleteSharedPool(deletePoolModal.pool.id, deletePoolModal.mode);
      if (res.success) {
        NativeHaptics.successMedium();
        triggerToast(
          deletePoolModal.mode === "reverse_all"
            ? `Deleted "${deletePoolModal.pool.name}" and reversed all entries.`
            : `Deleted "${deletePoolModal.pool.name}" (past transactions kept).`
        );
        setDeletePoolModal(null);
      } else {
        NativeHaptics.errorShake();
        triggerToast(`❌ ${res.error || "Cannot delete pool"}`);
      }
    } finally {
      setBusyKey(null);
    }
  };

  // Settle Billing Account shortcut
  const handleSettleBilling = (pool: SharedPool, settleAmount?: number) => {
    const holdingAcc = accountById.get(pool.holdingAccountId);
    const billingAcc = accountById.get(pool.billingAccountId);
    if (!holdingAcc || !billingAcc) {
      triggerToast("⚠️ Linked account not found.");
      return;
    }

    const amountToSettle = settleAmount ?? pool.totalCycleCost;

    if (billingAcc.kind === "credit_card") {
      openCreditCardPayment({
        cardId: billingAcc.id || billingAcc.name,
        sourceAccountId: holdingAcc.id || holdingAcc.name,
        amount: amountToSettle,
        paymentType: "custom",
        note: `${pool.name} — Cycle ${Math.max(1, pool.cyclesCompleted)}/${pool.cyclesTotal} settlement`,
      });
      return;
    }

    if (holdingAcc.id === billingAcc.id) {
      triggerToast("Holding and billing accounts are the same — no transfer needed.");
      return;
    }

    const cur = holdingAcc.currencyCode || currency;
    confirmAction(
      "Reimburse Billing Account",
      `Transfer ${formatCurrency(amountToSettle, cur)} from ${holdingAcc.name} → ${billingAcc.name}?`,
      async () => {
        const res = await addTransaction({
          type: "Transfer",
          amount: amountToSettle,
          category: "Transfer",
          account: holdingAcc.name,
          account_id: holdingAcc.id,
          to_account: billingAcc.name,
          to_account_id: billingAcc.id,
          date: formatLocalDate(),
          note: `${pool.name} — Billing reimbursement`,
          status: "cleared",
        });
        if (res.success) {
          triggerToast(`Transferred ${formatCurrency(amountToSettle, cur)} to ${billingAcc.name}!`);
        } else {
          triggerToast(`❌ ${res.error || "Transfer failed"}`);
        }
      }
    );
  };

  const handleUndoLastCycle = (pool: SharedPool) => {
    confirmAction(
      "Undo Last Billing Cycle",
      `Reverse Cycle ${pool.cyclesCompleted}/${pool.cyclesTotal} for "${pool.name}" and restore reserves?`,
      async () => {
        setBusyKey(`undo-${pool.id}`);
        try {
          const res = await undoLastSharedPoolCycle(pool.id);
          if (res.success) {
            NativeHaptics.successMedium();
            triggerToast(`Undid Cycle ${pool.cyclesCompleted} and restored reserves.`);
          } else {
            NativeHaptics.errorShake();
            triggerToast(`❌ ${res.error || "Unable to undo cycle"}`);
          }
        } finally {
          setBusyKey(null);
        }
      }
    );
  };

  const handleDeletePool = (
    pool: SharedPool,
    hasAnyActivity: boolean,
    paidMembersCount: number
  ) => {
    if (!hasAnyActivity) {
      confirmAction(
        "Delete Shared Pool",
        `Delete empty pool "${pool.name}"?`,
        async () => {
          setBusyKey(`delete-${pool.id}`);
          try {
            const res = await deleteSharedPool(pool.id, "empty_only");
            if (res.success) {
              NativeHaptics.successMedium();
              triggerToast(`Deleted "${pool.name}".`);
            } else {
              NativeHaptics.errorShake();
              triggerToast(`❌ ${res.error || "Cannot delete pool"}`);
            }
          } finally {
            setBusyKey(null);
          }
        }
      );
      return;
    }

    NativeHaptics.lightTick();
    setDeletePoolModal({
      pool,
      mode:
        pool.cyclesCompleted > 0 || pool.status === "completed"
          ? "keep_history"
          : "reverse_all",
      paidMembersCount,
    });
  };

  if (!isSharedPoolsEnabled) {
    return (
      <div className="p-4 sm:p-6 animate-in fade-in duration-500 space-y-5 pb-32 max-w-2xl mx-auto">
        <div className="flex items-center gap-3 pt-1 sm:pt-2">
          <Link
            href="/hub"
            className="p-2 bg-muted rounded-xl hover:bg-border transition-colors shrink-0"
            aria-label="Back to Hub"
          >
            <ArrowLeft className="w-5 h-5 text-foreground" />
          </Link>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold">Shared Pools</h1>
            <p className="text-xs text-muted-foreground font-medium">Module disabled</p>
          </div>
        </div>

        <div className="bg-card p-8 rounded-3xl shadow-soft border border-border/40 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-teal-500/10 text-teal-500 flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-bold text-foreground text-base">
              Shared Pools is turned off
            </h2>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
              Enable Shared Pools under Profile → Modules to manage prepaid shared subscriptions and reserves. Your existing data is safely preserved.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
            <Link
              href="/profile#modules-section"
              className="px-5 py-2.5 rounded-2xl text-xs font-bold text-white shadow-soft active:scale-[0.98] transition-all"
              style={{ backgroundColor: accentColor || "#0d9488" }}
            >
              Go to Profile → Modules
            </Link>
            <Link
              href="/hub"
              className="px-5 py-2.5 rounded-2xl text-xs font-bold bg-muted hover:bg-border text-foreground transition-colors"
            >
              Back to Hub
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 animate-in fade-in duration-500 space-y-5 pb-32 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 pt-1 sm:pt-2">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/hub"
            className="p-2 bg-muted rounded-xl hover:bg-border transition-colors shrink-0"
            aria-label="Back to Hub"
          >
            <ArrowLeft className="w-5 h-5 text-foreground" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold truncate">Shared Pools</h1>
            <p className="text-xs text-muted-foreground font-medium truncate">
              Prepaid subscriptions &amp; protected reserve pools
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="px-3.5 py-2.5 rounded-2xl text-xs font-bold text-white shadow-soft flex items-center gap-1.5 active:scale-95 transition-all shrink-0 cursor-pointer"
          style={{ backgroundColor: accentColor || "#0d9488" }}
        >
          <Plus className="w-4 h-4" />
          <span>New Pool</span>
        </button>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="bg-card p-4 rounded-2xl shadow-soft border border-border/40">
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">
            Total Reserved
          </p>
          <p className="text-lg font-black text-teal-600 dark:text-teal-400">
            {formatCurrency(summaryStats.totalReserved)}
          </p>
          <p className="text-[10px] text-muted-foreground font-medium mt-0.5">
            Protected from spendable cash
          </p>
        </div>

        <div className="bg-card p-4 rounded-2xl shadow-soft border border-border/40">
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">
            Friends&apos; Liability
          </p>
          <p className="text-lg font-black text-foreground">
            {formatCurrency(summaryStats.friendsReserve)}
          </p>
          <p className="text-[10px] text-muted-foreground font-medium mt-0.5">
            Excluded from Net Worth
          </p>
        </div>

        <div className="bg-card p-4 rounded-2xl shadow-soft border border-border/40 col-span-2 sm:col-span-1">
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">
            My Prefund Reserve
          </p>
          <p className="text-lg font-black" style={{ color: accentColor }}>
            {formatCurrency(summaryStats.userPrefund)}
          </p>
          <p className="text-[10px] text-muted-foreground font-medium mt-0.5">
            {activePools.length} active pool{activePools.length !== 1 ? "s" : ""}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex bg-muted p-1 rounded-2xl">
        {(
          [
            { key: "active", label: `Active & Collecting (${activePools.length})`, icon: Clock },
            { key: "completed", label: `Completed (${completedPools.length})`, icon: Check },
          ] as const
        ).map(({ key, label, icon: Icon }) => {
          const isSelected = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setActiveTab(key);
                NativeHaptics.lightTick();
              }}
              className={`flex-1 py-2.5 text-xs sm:text-sm font-semibold rounded-xl transition-all flex items-center justify-center gap-1.5 ${isSelected ? "text-white shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              style={isSelected ? { backgroundColor: accentColor } : {}}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Pool Cards */}
      {displayedPools.length === 0 ? (
        <div className="bg-card p-8 rounded-3xl shadow-soft border border-border/40 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-teal-500/10 text-teal-500 flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <p className="font-bold text-foreground text-sm">
            {activeTab === "active"
              ? "No active Shared Pools yet"
              : "No completed Shared Pools yet"}
          </p>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            {activeTab === "active"
              ? "Set up a Shared Pool (e.g. Spotify Family or iCloud+) to safeguard collected friend funds and recognize your share monthly with zero double-counting."
              : "Pools automatically move here once all billing cycles are completed."}
          </p>
          {activeTab === "active" && (
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 rounded-xl text-xs font-bold text-white shadow-soft"
              style={{ backgroundColor: accentColor }}
            >
              + Create First Pool
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {displayedPools.map((pool) => {
            const holdingAcc = accountById.get(pool.holdingAccountId);
            const billingAcc = accountById.get(pool.billingAccountId);
            const poolCur = holdingAcc?.currencyCode || currency;

            const members = sharedPoolMembers.filter((m) => m.poolId === pool.id);
            const selfMember = members.find((m) => m.isSelf);
            const friendMembers = members.filter((m) => !m.isSelf);
            const cycles = sharedPoolCycles
              .filter((c) => c.poolId === pool.id)
              .sort((a, b) => b.cycleNumber - a.cycleNumber);

            const totalLockedCents =
              Math.round(pool.friendsReserveBalance * 100) +
              Math.round(pool.userPrefundBalance * 100);
            const totalLocked = totalLockedCents / 100;
            const progressPct =
              pool.cyclesTotal > 0
                ? Math.min(100, (pool.cyclesCompleted / pool.cyclesTotal) * 100)
                : 0;
            const nextBillDate =
              pool.status === "completed"
                ? null
                : computeNextBillingDate(pool.billingDay, pool.lastBilledAt);

            const paidMembersCount = members.filter((m) => m.paidAmount > 0).length;
            const hasAnyActivity =
              pool.cyclesCompleted > 0 || paidMembersCount > 0;
            const isHistoryExpanded = Boolean(expandedHistoryPoolIds[pool.id]);
            const nextSplit =
              pool.cyclesCompleted < pool.cyclesTotal
                ? computeCycleSplitCents({
                  cycleNumber: pool.cyclesCompleted + 1,
                  cyclesTotal: pool.cyclesTotal,
                  cycleCostCents: Math.round(pool.totalCycleCost * 100),
                  userSlots: pool.userSlots,
                  totalMembers: pool.totalMembers,
                  friendsReserveCents: Math.round(pool.friendsReserveBalance * 100),
                  userPrefundCents: Math.round(pool.userPrefundBalance * 100),
                })
                : null;

            return (
              <motion.div
                key={pool.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-card rounded-3xl p-4 sm:p-5 border border-border/50 shadow-soft space-y-4"
              >
                {/* Top Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base sm:text-lg font-black text-foreground truncate">
                        {pool.name}
                      </h2>
                      <span
                        className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${pool.status === "completed"
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            : pool.status === "active"
                              ? "bg-teal-500/15 text-teal-600 dark:text-teal-400"
                              : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          }`}
                      >
                        {pool.status}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                        {pool.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground font-medium mt-1">
                      Hold: <strong className="text-foreground">{holdingAcc?.name || "Account"}</strong> · Bill:{" "}
                      <strong className="text-foreground">{billingAcc?.name || "Account"}</strong> ·{" "}
                      {formatCurrency(pool.totalCycleCost, poolCur)}/cycle
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {pool.status !== "completed" && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditPoolModal({
                            pool,
                            name: pool.name,
                            category: pool.category,
                            billingDay: String(pool.billingDay),
                            newCost: pool.totalCycleCost.toFixed(2),
                            adjustExpectations: true,
                          })
                        }
                        title="Edit pool settings (billing day & cost)"
                        aria-label={`Edit settings for ${pool.name}`}
                        className="p-2 rounded-xl bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeletePool(pool, hasAnyActivity, paidMembersCount)}
                      disabled={busyKey === `delete-${pool.id}`}
                      title="Delete pool"
                      aria-label={`Delete ${pool.name}`}
                      className="p-2 rounded-xl bg-muted/60 hover:bg-rose-500/15 text-muted-foreground hover:text-rose-500 transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Progress Bar & Next Billing */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-foreground">
                      Cycles: {pool.cyclesCompleted} / {pool.cyclesTotal}
                    </span>
                    {nextBillDate ? (
                      <span className="text-muted-foreground flex items-center gap-1 text-[11px]">
                        <Calendar className="w-3.5 h-3.5" />
                        Next bill: {nextBillDate}
                      </span>
                    ) : (
                      <span className="text-emerald-500 text-[11px]">All cycles completed</span>
                    )}
                  </div>
                  <div className="h-2.5 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${progressPct}%`,
                        backgroundColor:
                          pool.status === "completed" ? "#10b981" : accentColor || "#0d9488",
                      }}
                    />
                  </div>
                </div>

                {/* Reserve Breakdown */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-muted/40 p-2.5 rounded-2xl border border-border/30">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                      Friends Reserve
                    </p>
                    <p className="text-xs sm:text-sm font-black text-foreground mt-0.5">
                      {formatCurrency(pool.friendsReserveBalance, poolCur)}
                    </p>
                  </div>
                  <div className="bg-muted/40 p-2.5 rounded-2xl border border-border/30">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                      My Prefund
                    </p>
                    <p className="text-xs sm:text-sm font-black text-foreground mt-0.5">
                      {formatCurrency(pool.userPrefundBalance, poolCur)}
                    </p>
                  </div>
                  <div className="bg-teal-500/10 p-2.5 rounded-2xl border border-teal-500/20">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300 truncate">
                      Locked in {holdingAcc?.name || "Hold"}
                    </p>
                    <p className="text-xs sm:text-sm font-black text-teal-600 dark:text-teal-400 mt-0.5">
                      {formatCurrency(totalLocked, poolCur)}
                    </p>
                  </div>
                </div>

                {/* Member Collection Checklist */}
                <div className="space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">
                    Member Contributions ({pool.userSlots}/{pool.totalMembers} my slots)
                  </p>

                  {/* Self Pre-fund Row (full_prefund mode) */}
                  {pool.fundingMode === "full_prefund" && (
                    <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-muted/30 border border-border/40">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-foreground">
                            {selfMember?.memberName || "Me (My Share)"}
                          </span>
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                            {pool.userSlots} slot{pool.userSlots > 1 ? "s" : ""}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground font-medium mt-0.5">
                          Funded:{" "}
                          <strong className="text-foreground">
                            {formatCurrency(selfMember?.paidAmount ?? pool.userPrefundBalance, poolCur)}
                          </strong>{" "}
                          /{" "}
                          {formatCurrency(
                            selfMember?.expectedAmount ??
                            computePoolSchedulePreview({
                              totalCycleCost: pool.totalCycleCost,
                              totalMembers: pool.totalMembers,
                              userSlots: pool.userSlots,
                              cyclesTotal: pool.cyclesTotal,
                            }).userAnnualTotalCents / 100,
                            poolCur
                          )}
                        </p>
                      </div>

                      {pool.status !== "completed" &&
                        (selfMember && selfMember.paidAmount >= selfMember.expectedAmount - 0.005 ? (
                          <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 px-2.5 py-1 rounded-xl flex items-center gap-1 shrink-0">
                            <Check className="w-3 h-3" />
                            Funded
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openPrefundModal(pool, selfMember)}
                            className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-primary/15 text-primary hover:bg-primary/25 transition-colors shrink-0 cursor-pointer"
                          >
                            Fund My Share
                          </button>
                        ))}
                    </div>
                  )}

                  {/* Friends Rows */}
                  {friendMembers.map((member) => {
                    const remaining = Math.max(
                      0,
                      roundCurrency(member.expectedAmount - member.paidAmount)
                    );
                    const isPaidFull = remaining <= 0.005;
                    return (
                      <div
                        key={member.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-muted/30 border border-border/40"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-foreground truncate">
                              {member.memberName}
                            </span>
                            {member.slots > 1 && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                {member.slots} slots
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground font-medium mt-0.5">
                            Paid:{" "}
                            <strong className="text-foreground">
                              {formatCurrency(member.paidAmount, poolCur)}
                            </strong>{" "}
                            / {formatCurrency(member.expectedAmount, poolCur)}
                            {!isPaidFull && member.paidAmount > 0 && (
                              <span className="text-amber-600 dark:text-amber-400 font-bold ml-1">
                                ({formatCurrency(remaining, poolCur)} due)
                              </span>
                            )}
                          </p>
                        </div>

                        {isPaidFull ? (
                          <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 px-2.5 py-1 rounded-xl flex items-center gap-1 shrink-0">
                            <Check className="w-3 h-3" />
                            Paid
                          </span>
                        ) : pool.status !== "completed" ? (
                          <button
                            type="button"
                            onClick={() => openDepositModal(pool, member)}
                            className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-teal-500/15 text-teal-600 dark:text-teal-400 hover:bg-teal-500/25 transition-colors shrink-0 cursor-pointer"
                          >
                            {member.paidAmount > 0 ? "Record Top-Up" : "Mark Paid"}
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {/* Action Footer */}
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  {pool.status !== "completed" && (
                    <button
                      type="button"
                      onClick={() => openCycleModal(pool)}
                      className="flex-1 py-2.5 px-3.5 rounded-2xl text-xs font-bold text-white shadow-soft flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
                      style={{ backgroundColor: accentColor || "#0d9488" }}
                    >
                      <TrendingUp className="w-4 h-4" />
                      <span>
                        Log Cycle {pool.cyclesCompleted + 1}/{pool.cyclesTotal} (
                        {formatCurrency(pool.totalCycleCost, poolCur)})
                      </span>
                    </button>
                  )}

                  {pool.cyclesCompleted > 0 && billingAcc && holdingAcc && billingAcc.id !== holdingAcc.id && (() => {
                    const lastCycleCost = cycles[0]?.cycleCost ?? pool.totalCycleCost;
                    return (
                      <button
                        type="button"
                        onClick={() => handleSettleBilling(pool, lastCycleCost)}
                        className="flex-1 py-2.5 px-3.5 rounded-2xl text-xs font-bold bg-muted hover:bg-border text-foreground flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
                      >
                        {billingAcc.kind === "credit_card" ? (
                          <CreditCard className="w-4 h-4 text-rose-500" />
                        ) : (
                          <ArrowRightLeft className="w-4 h-4 text-blue-500" />
                        )}
                        <span>
                          Settle {billingAcc.name} ({formatCurrency(lastCycleCost, poolCur)})
                        </span>
                      </button>
                    );
                  })()}
                </div>

                {/* Next Cycle Split Preview Pill */}
                {nextSplit && (
                  <p className="text-[10px] text-muted-foreground font-medium px-1">
                    Next cycle split: My Expense{" "}
                    <strong className="text-foreground">
                      {formatCurrency(nextSplit.userShareCents / 100, poolCur)}
                    </strong>{" "}
                    · Friends Drawdown{" "}
                    <strong className="text-foreground">
                      {formatCurrency(nextSplit.friendsShareCents / 100, poolCur)}
                    </strong>
                    {nextSplit.shortfallCents > 0 && (
                      <span className="text-amber-500 font-bold ml-1">
                        (⚠ {formatCurrency(nextSplit.shortfallCents / 100, poolCur)} reserve shortfall)
                      </span>
                    )}
                  </p>
                )}

                {/* Cycle History & Undo */}
                {cycles.length > 0 && (
                  <div className="pt-2 border-t border-border/30">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedHistoryPoolIds((prev) => ({
                            ...prev,
                            [pool.id]: !prev[pool.id],
                          }))
                        }
                        className="text-[11px] font-bold text-muted-foreground hover:text-foreground flex items-center gap-1 cursor-pointer"
                      >
                        {isHistoryExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        <span>Cycle History ({cycles.length})</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleUndoLastCycle(pool)}
                        disabled={busyKey === `undo-${pool.id}`}
                        className="text-[11px] font-bold text-rose-500 hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Undo Last Cycle</span>
                      </button>
                    </div>

                    {isHistoryExpanded && (
                      <div className="mt-2.5 space-y-1.5 max-h-48 overflow-y-auto hide-scrollbar">
                        {cycles.map((c) => (
                          <div
                            key={c.id}
                            className="flex items-center justify-between text-[11px] px-3 py-2 rounded-xl bg-muted/30 border border-border/30"
                          >
                            <div>
                              <span className="font-bold text-foreground">
                                Cycle {c.cycleNumber}/{pool.cyclesTotal}
                              </span>
                              <span className="text-muted-foreground ml-2">{c.billingDate}</span>
                            </div>
                            <div className="text-right font-mono">
                              <span className="font-bold text-foreground">
                                {formatCurrency(c.cycleCost, poolCur)}
                              </span>
                              <span className="text-[10px] text-muted-foreground block">
                                Me {formatCurrency(c.userShare, poolCur)} · Pool{" "}
                                {formatCurrency(c.friendsShare, poolCur)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>
      )}

      {/* ─── CREATE POOL MODAL ──────────────────────────────────────────────── */}
      <AnimatePresence>
        {showCreateModal && (
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              role="dialog"
              aria-modal="true"
              aria-labelledby="create-pool-title"
              className="bg-card w-full max-w-lg rounded-t-[2rem] sm:rounded-[2rem] shadow-heavy border border-border/50 max-h-[90dvh] flex flex-col overflow-hidden"
            >
              <div className="shrink-0 px-6 py-4 border-b border-border/30 flex items-center justify-between bg-muted/20">
                <div>
                  <h2 id="create-pool-title" className="text-lg font-black">
                    New Shared Pool
                  </h2>
                  <p className="text-[11px] text-muted-foreground font-medium">
                    Isolate prepaid subscription reserves
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  aria-label="Close"
                  className="p-2 rounded-full hover:bg-muted text-muted-foreground"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Pool Name
                    </label>
                    <input
                      type="text"
                      value={poolName}
                      onChange={(e) => setPoolName(e.target.value)}
                      placeholder="e.g. Spotify Family"
                      className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-sm font-semibold outline-none border border-border/50"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Expense Category
                    </label>
                    <CustomSelect
                      value={poolCategory}
                      onChange={setPoolCategory}
                      options={categories}
                      size="md"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Holding Account (Reserve)
                    </label>
                    <CustomSelect
                      value={holdingAccountId}
                      onChange={setHoldingAccountId}
                      options={liquidAccounts
                        .filter((a) => isValidUuid(a.id))
                        .map((a) => ({
                          value: a.id!,
                          label: `${a.name} (${a.currencyCode})`,
                        }))}
                      placeholder="Select holding account"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Billing Account (Auto-Debit)
                    </label>
                    <CustomSelect
                      value={billingAccountId}
                      onChange={setBillingAccountId}
                      options={activeAccounts
                        .filter((a) => isValidUuid(a.id))
                        .map((a) => ({
                          value: a.id!,
                          label: `${a.name} (${a.currencyCode})`,
                          badge: a.kind === "credit_card" ? "Card" : undefined,
                        }))}
                      placeholder="Select billing account"
                    />
                  </div>
                </div>

                {/* Funding Mode */}
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                    Funding Mode
                  </label>
                  <div className="grid grid-cols-2 gap-2 bg-muted p-1 rounded-2xl">
                    {(
                      [
                        { key: "full_prefund", label: "Full Pre-Fund (Friends + Me)" },
                        { key: "friends_only", label: "Friends Reserve Only" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => setFundingMode(m.key)}
                        className={`py-2 px-2 rounded-xl text-[11px] font-bold transition-all ${fundingMode === m.key
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground"
                          }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Cycle Cost
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={cycleCost}
                      onChange={(e) => setCycleCost(e.target.value)}
                      className="w-full bg-muted px-3 py-2 rounded-xl text-sm font-bold outline-none border border-border/50"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Cycles
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={cyclesTotal}
                      onChange={(e) => setCyclesTotal(e.target.value)}
                      className="w-full bg-muted px-3 py-2 rounded-xl text-sm font-bold outline-none border border-border/50"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Total Slots
                    </label>
                    <input
                      type="number"
                      min="2"
                      value={totalMembers}
                      onChange={(e) => {
                        setTotalMembers(e.target.value);
                        syncFriendListSize(e.target.value, userSlots);
                      }}
                      className="w-full bg-muted px-3 py-2 rounded-xl text-sm font-bold outline-none border border-border/50"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      My Slots
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={userSlots}
                      onChange={(e) => {
                        setUserSlots(e.target.value);
                        syncFriendListSize(totalMembers, e.target.value);
                      }}
                      className="w-full bg-muted px-3 py-2 rounded-xl text-sm font-bold outline-none border border-border/50"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                    Billing Day of Month (1–31)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={billingDay}
                    onChange={(e) => setBillingDay(e.target.value)}
                    className="w-full bg-muted px-3 py-2 rounded-xl text-sm font-bold outline-none border border-border/50"
                  />
                </div>

                {/* Friend Members */}
                <div className="space-y-2">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                    Friend Members ({friendInputs.reduce((s, f) => s + f.slots, 0)} slots)
                  </label>
                  <div className="space-y-2">
                    {friendInputs.map((f, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={f.name}
                          onChange={(e) =>
                            setFriendInputs((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, name: e.target.value } : item
                              )
                            )
                          }
                          placeholder={`Friend ${idx + 1}`}
                          className="flex-1 bg-muted px-3 py-2 rounded-xl text-xs font-semibold outline-none border border-border/50"
                        />
                        <input
                          type="number"
                          min="1"
                          value={f.slots}
                          onChange={(e) =>
                            setFriendInputs((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, slots: Math.max(1, Number(e.target.value) || 1) }
                                  : item
                              )
                            )
                          }
                          aria-label={`Slots for ${f.name}`}
                          className="w-20 bg-muted px-3 py-2 rounded-xl text-xs font-bold text-center outline-none border border-border/50"
                        />
                        <span className="text-[10px] font-bold text-muted-foreground">slot(s)</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Live Auto-Calculation Preview */}
                {(() => {
                  const createPoolCur = accountById.get(holdingAccountId)?.currencyCode || currency;
                  return (
                    <div className="p-3.5 rounded-2xl bg-teal-500/10 border border-teal-500/20 space-y-1.5 text-xs">
                      <div className="flex items-center gap-1.5 font-black text-teal-700 dark:text-teal-300">
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>Exact Cent Reconciliation Preview</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Per-slot total ({cyclesTotal} cycles):</span>
                        <span className="font-bold font-mono">
                          {formatCurrency(createPreview.perSlotTotalCents / 100, createPoolCur)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Friends&apos; total deposit:</span>
                        <span className="font-bold font-mono">
                          {formatCurrency(createPreview.friendsAnnualTotalCents / 100, createPoolCur)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">My total share:</span>
                        <span className="font-bold font-mono">
                          {formatCurrency(createPreview.userAnnualTotalCents / 100, createPoolCur)}
                        </span>
                      </div>
                      <div className="pt-1 border-t border-teal-500/20 text-[11px] text-muted-foreground">
                        {createPreview.hasAlternatingSplit ? (
                          <span>
                            Monthly split alternates{" "}
                            <strong className="text-foreground">
                              {formatCurrency(createPreview.oddCycleUserCents / 100, createPoolCur)} /{" "}
                              {formatCurrency(createPreview.evenCycleUserCents / 100, createPoolCur)}
                            </strong>{" "}
                            (me) and{" "}
                            <strong className="text-foreground">
                              {formatCurrency(createPreview.oddCycleFriendsCents / 100, createPoolCur)} /{" "}
                              {formatCurrency(createPreview.evenCycleFriendsCents / 100, createPoolCur)}
                            </strong>{" "}
                            (friends) to reconcile exact {formatCurrency(createPreview.totalPoolCostCents / 100, createPoolCur)}.
                          </span>
                        ) : (
                          <span>
                            Monthly split:{" "}
                            <strong className="text-foreground">
                              {formatCurrency(createPreview.oddCycleUserCents / 100, createPoolCur)}
                            </strong>{" "}
                            (me) +{" "}
                            <strong className="text-foreground">
                              {formatCurrency(createPreview.oddCycleFriendsCents / 100, createPoolCur)}
                            </strong>{" "}
                            (friends).
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })()}

              </div>

              <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md">
                <button
                  type="button"
                  disabled={busyKey === "create-pool"}
                  onClick={handleCreateSubmit}
                  className="w-full py-3.5 rounded-2xl text-sm font-bold text-white shadow-soft active:scale-[0.98] transition-all disabled:opacity-50"
                  style={{ backgroundColor: accentColor || "#0d9488" }}
                >
                  {busyKey === "create-pool" ? "Creating..." : "Create Shared Pool"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─── MARK PAID (FRIEND DEPOSIT) MODAL ───────────────────────────────── */}
      <AnimatePresence>
        {depositModal && (
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ y: 30, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 30, opacity: 0 }}
              role="dialog"
              aria-modal="true"
              className="bg-card w-full max-w-md rounded-t-[2rem] sm:rounded-[2rem] border border-border/50 shadow-heavy max-h-[90dvh] flex flex-col overflow-hidden"
            >
              <div className="shrink-0 px-5 pt-5 pb-3 flex items-center justify-between border-b border-border/30">
                <div>
                  <h3 className="font-black text-base">Record Friend Deposit</h3>
                  <p className="text-xs text-muted-foreground">
                    {depositModal.member.memberName} →{" "}
                    {accountById.get(depositModal.pool.holdingAccountId)?.name || "Holding Account"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDepositModal(null)}
                  className="p-1.5 rounded-full hover:bg-muted text-muted-foreground"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 space-y-4">
                <div className="space-y-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Amount
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={depositModal.amount}
                      onChange={(e) =>
                        setDepositModal((prev) => (prev ? { ...prev, amount: e.target.value } : null))
                      }
                      className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-base font-black outline-none border border-border/50"
                    />
                  </div>
                  <CustomDatePicker
                    label="Deposit Date"
                    value={depositModal.date}
                    onChange={(d) =>
                      setDepositModal((prev) => (prev ? { ...prev, date: d } : null))
                    }
                    accentColor={accentColor}
                  />
                  <input
                    type="text"
                    placeholder="Optional note (e.g. DuitNow transfer)"
                    value={depositModal.note}
                    onChange={(e) =>
                      setDepositModal((prev) => (prev ? { ...prev, note: e.target.value } : null))
                    }
                    className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-xs font-semibold outline-none border border-border/50"
                  />
                </div>

                <p className="text-[11px] text-muted-foreground bg-muted/40 p-2.5 rounded-xl">
                  Increases holding cash &amp; Friends&apos; Reserve equally — excluded from personal Income &amp; Net Worth.
                </p>
              </div>

              <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md">
                <button
                  type="button"
                  disabled={busyKey === `deposit-${depositModal.member.id}`}
                  onClick={handleConfirmDeposit}
                  className="w-full py-3 rounded-2xl text-sm font-bold text-white shadow-soft disabled:opacity-50"
                  style={{ backgroundColor: accentColor || "#0d9488" }}
                >
                  {busyKey === `deposit-${depositModal.member.id}` ? "Saving..." : "Confirm Deposit"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─── FUND MY SHARE MODAL ────────────────────────────────────────────── */}
      <AnimatePresence>
        {prefundModal && (
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ y: 30, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 30, opacity: 0 }}
              role="dialog"
              aria-modal="true"
              className="bg-card w-full max-w-md rounded-t-[2rem] sm:rounded-[2rem] border border-border/50 shadow-heavy max-h-[90dvh] flex flex-col overflow-hidden"
            >
              <div className="shrink-0 px-5 pt-5 pb-3 flex items-center justify-between border-b border-border/30">
                <div>
                  <h3 className="font-black text-base">Fund My Annual Share</h3>
                  <p className="text-xs text-muted-foreground">
                    Transfer into{" "}
                    {accountById.get(prefundModal.pool.holdingAccountId)?.name || "Holding Account"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPrefundModal(null)}
                  className="p-1.5 rounded-full hover:bg-muted text-muted-foreground"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 space-y-4">
                <div className="space-y-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Source Account
                    </label>
                    <CustomSelect
                      value={prefundModal.sourceAccountId}
                      onChange={(val) =>
                        setPrefundModal((prev) =>
                          prev ? { ...prev, sourceAccountId: val } : null
                        )
                      }
                      options={liquidAccounts
                        .filter((a) => isValidUuid(a.id))
                        .map((a) => ({
                          value: a.id!,
                          label:
                            a.id === prefundModal.pool.holdingAccountId
                              ? `${a.name} (Earmark existing balance)`
                              : `${a.name} (${a.currencyCode})`,
                        }))}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Amount
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={prefundModal.amount}
                      onChange={(e) =>
                        setPrefundModal((prev) => (prev ? { ...prev, amount: e.target.value } : null))
                      }
                      className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-base font-black outline-none border border-border/50"
                    />
                  </div>
                  <CustomDatePicker
                    label="Transfer Date"
                    value={prefundModal.date}
                    onChange={(d) =>
                      setPrefundModal((prev) => (prev ? { ...prev, date: d } : null))
                    }
                    accentColor={accentColor}
                  />
                  <input
                    type="text"
                    placeholder="Optional note"
                    value={prefundModal.note}
                    onChange={(e) =>
                      setPrefundModal((prev) => (prev ? { ...prev, note: e.target.value } : null))
                    }
                    className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-xs font-semibold outline-none border border-border/50"
                  />
                </div>

                <p className="text-[11px] text-muted-foreground bg-muted/40 p-2.5 rounded-xl">
                  {prefundModal.sourceAccountId === prefundModal.pool.holdingAccountId
                    ? "Earmarks funds already inside your holding account without creating a transfer."
                    : "Records an internal transfer (not an expense). Your expense is recognized monthly as cycles bill."}
                </p>
              </div>

              <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md">
                <button
                  type="button"
                  disabled={busyKey === `prefund-${prefundModal.pool.id}`}
                  onClick={handleConfirmPrefund}
                  className="w-full py-3 rounded-2xl text-sm font-bold text-white shadow-soft disabled:opacity-50"
                  style={{ backgroundColor: accentColor || "#0d9488" }}
                >
                  {busyKey === `prefund-${prefundModal.pool.id}` ? "Saving..." : "Confirm Pre-Fund"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─── LOG MONTHLY BILLING CYCLE MODAL ────────────────────────────────── */}
      <AnimatePresence>
        {cycleModal && cycleModalSplit && (() => {
          const cyclePoolCur = accountById.get(cycleModal.pool.holdingAccountId)?.currencyCode || currency;
          return (
            <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm">
              <motion.div
                initial={{ y: 30, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 30, opacity: 0 }}
                role="dialog"
                aria-modal="true"
                className="bg-card w-full max-w-md rounded-t-[2rem] sm:rounded-[2rem] border border-border/50 shadow-heavy max-h-[90dvh] flex flex-col overflow-hidden"
              >
                <div className="shrink-0 px-5 pt-5 pb-3 flex items-center justify-between border-b border-border/30">
                  <div>
                    <h3 className="font-black text-base">
                      Log Cycle {cycleModal.pool.cyclesCompleted + 1}/{cycleModal.pool.cyclesTotal}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Billed to{" "}
                      {accountById.get(cycleModal.pool.billingAccountId)?.name || "Billing Account"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCycleModal(null)}
                    className="p-1.5 rounded-full hover:bg-muted text-muted-foreground"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 space-y-4">
                  <div className="p-3.5 rounded-2xl bg-muted/40 border border-border/40 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">My Personal Expense:</span>
                      <span className="font-black text-rose-500">
                        {formatCurrency(cycleModalSplit.userShareCents / 100, cyclePoolCur)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Friends&apos; Pool Drawdown:</span>
                      <span className="font-black text-teal-600 dark:text-teal-400">
                        {formatCurrency(cycleModalSplit.friendsShareCents / 100, cyclePoolCur)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-border/40">
                      <span className="font-bold text-foreground">Total Card / Bill Charge:</span>
                      <span className="font-black text-foreground">
                        {formatCurrency(cycleModalSplit.cycleCostCents / 100, cyclePoolCur)}
                      </span>
                    </div>
                  </div>

                  {cycleModalSplit.shortfallCents > 0 && (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-[11px] font-semibold flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Friends&apos; reserve is short by{" "}
                        {formatCurrency(cycleModalSplit.shortfallCents / 100, cyclePoolCur)}. The uncovered amount is
                        absorbed into your personal share until friends top up.
                      </span>
                    </div>
                  )}

                  <div className="space-y-3">
                    <CustomDatePicker
                      label="Billing Date"
                      value={cycleModal.date}
                      onChange={(d) =>
                        setCycleModal((prev) => (prev ? { ...prev, date: d } : null))
                      }
                      accentColor={accentColor}
                    />
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                        Cycle Bill Amount
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={cycleModal.overrideCost}
                        onChange={(e) =>
                          setCycleModal((prev) =>
                            prev ? { ...prev, overrideCost: e.target.value } : null
                          )
                        }
                        className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-sm font-bold outline-none border border-border/50"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Optional note"
                      value={cycleModal.note}
                      onChange={(e) =>
                        setCycleModal((prev) => (prev ? { ...prev, note: e.target.value } : null))
                      }
                      className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-xs font-semibold outline-none border border-border/50"
                    />
                  </div>
                </div>

                <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md">
                  <button
                    type="button"
                    disabled={busyKey === `cycle-${cycleModal.pool.id}`}
                    onClick={handleConfirmCycle}
                    className="w-full py-3 rounded-2xl text-sm font-bold text-white shadow-soft disabled:opacity-50"
                    style={{ backgroundColor: accentColor || "#0d9488" }}
                  >
                    {busyKey === `cycle-${cycleModal.pool.id}` ? "Logging..." : "Confirm & Log Bill"}
                  </button>
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* ─── EDIT POOL SETTINGS MODAL ───────────────────────────────────────── */}
      <AnimatePresence>
        {editPoolModal && (
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ y: 30, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 30, opacity: 0 }}
              role="dialog"
              aria-modal="true"
              className="bg-card w-full max-w-md rounded-t-[2rem] sm:rounded-[2rem] border border-border/50 shadow-heavy max-h-[90dvh] flex flex-col overflow-hidden"
            >
              <div className="shrink-0 px-5 pt-5 pb-3 flex items-center justify-between border-b border-border/30">
                <div>
                  <h3 className="font-black text-base">Edit Pool Settings</h3>
                  <p className="text-xs text-muted-foreground">
                    Update billing day or cost for remaining{" "}
                    {editPoolModal.pool.cyclesTotal - editPoolModal.pool.cyclesCompleted} cycle(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditPoolModal(null)}
                  className="p-1.5 rounded-full hover:bg-muted text-muted-foreground"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Pool Name
                    </label>
                    <input
                      type="text"
                      value={editPoolModal.name}
                      onChange={(e) =>
                        setEditPoolModal((prev) =>
                          prev ? { ...prev, name: e.target.value } : null
                        )
                      }
                      className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-sm font-bold outline-none border border-border/50"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Expense Category
                    </label>
                    <CustomSelect
                      value={editPoolModal.category}
                      onChange={(val) =>
                        setEditPoolModal((prev) =>
                          prev ? { ...prev, category: val } : null
                        )
                      }
                      options={categories}
                      size="md"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Billing Day (1–31)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={editPoolModal.billingDay}
                      onChange={(e) =>
                        setEditPoolModal((prev) =>
                          prev ? { ...prev, billingDay: e.target.value } : null
                        )
                      }
                      className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-base font-black outline-none border border-border/50"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                      Cycle Cost
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={editPoolModal.newCost}
                      onChange={(e) =>
                        setEditPoolModal((prev) =>
                          prev ? { ...prev, newCost: e.target.value } : null
                        )
                      }
                      className="w-full bg-muted px-3.5 py-2.5 rounded-xl text-base font-black outline-none border border-border/50"
                    />
                  </div>
                </div>

                <p className="text-[11px] text-muted-foreground bg-muted/40 px-3 py-2 rounded-xl flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Next scheduled bill:{" "}
                    <strong className="text-foreground">
                      {computeNextBillingDate(
                        Math.min(31, Math.max(1, Math.floor(Number(editPoolModal.billingDay) || 1))),
                        editPoolModal.pool.lastBilledAt
                      )}
                    </strong>
                  </span>
                </p>

                {Math.abs((Number(editPoolModal.newCost) || 0) - editPoolModal.pool.totalCycleCost) > 0.001 && (
                  <label className="flex items-center gap-2.5 text-xs font-semibold text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editPoolModal.adjustExpectations}
                      onChange={(e) =>
                        setEditPoolModal((prev) =>
                          prev ? { ...prev, adjustExpectations: e.target.checked } : null
                        )
                      }
                      className="w-4 h-4 rounded border-border"
                    />
                    <span>Recalculate member expected totals so friends see top-up due</span>
                  </label>
                )}
              </div>

              <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md">
                <button
                  type="button"
                  disabled={busyKey === `edit-pool-${editPoolModal.pool.id}`}
                  onClick={handleConfirmEditPool}
                  className="w-full py-3 rounded-2xl text-sm font-bold text-white shadow-soft disabled:opacity-50"
                  style={{ backgroundColor: accentColor || "#0d9488" }}
                >
                  {busyKey === `edit-pool-${editPoolModal.pool.id}` ? "Saving..." : "Save Pool Settings"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─── TWO-MODE DELETE POOL MODAL ─────────────────────────────────────── */}
      <AnimatePresence>
        {deletePoolModal && (
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ y: 30, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 30, opacity: 0 }}
              role="dialog"
              aria-modal="true"
              className="bg-card w-full max-w-md rounded-t-[2rem] sm:rounded-[2rem] border border-border/50 shadow-heavy max-h-[90dvh] flex flex-col overflow-hidden"
            >
              <div className="shrink-0 px-5 pt-5 pb-3 flex items-center justify-between border-b border-border/30">
                <div>
                  <h3 className="font-black text-base text-rose-500">Delete &quot;{deletePoolModal.pool.name}&quot;</h3>
                  <p className="text-xs text-muted-foreground">
                    {deletePoolModal.pool.cyclesCompleted}/{deletePoolModal.pool.cyclesTotal} cycles ·{" "}
                    {deletePoolModal.paidMembersCount} paid member(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDeletePoolModal(null)}
                  className="p-1.5 rounded-full hover:bg-muted text-muted-foreground"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 space-y-3">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  This pool already has recorded deposits or billing cycles. Choose how to handle its ledger transactions:
                </p>

                <button
                  type="button"
                  onClick={() =>
                    setDeletePoolModal((prev) =>
                      prev ? { ...prev, mode: "reverse_all" } : null
                    )
                  }
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all space-y-1 cursor-pointer ${
                    deletePoolModal.mode === "reverse_all"
                      ? "border-rose-500 bg-rose-500/10"
                      : "border-border/50 bg-muted/30 hover:bg-muted/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-foreground">
                      Delete &amp; Reverse All Entries
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-500">
                      Best for mistakes
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Soft-deletes all pool deposits, prefunds, and cycle charges, restoring account balances as if the pool never existed.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setDeletePoolModal((prev) =>
                      prev ? { ...prev, mode: "keep_history" } : null
                    )
                  }
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all space-y-1 cursor-pointer ${
                    deletePoolModal.mode === "keep_history"
                      ? "border-primary bg-primary/10"
                      : "border-border/50 bg-muted/30 hover:bg-muted/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-foreground">
                      Delete Pool &amp; Keep Transactions
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                      Best for completed
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Removes the pool and frees reserved cash while keeping all past bank and card transactions intact in History.
                  </p>
                </button>
              </div>

              <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 border-t border-border/30 bg-card/95 backdrop-blur-md flex gap-2">
                <button
                  type="button"
                  onClick={() => setDeletePoolModal(null)}
                  className="flex-1 py-3 rounded-2xl text-sm font-bold bg-muted hover:bg-border text-foreground transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyKey === `delete-${deletePoolModal.pool.id}`}
                  onClick={handleConfirmDeleteWithActivity}
                  className="flex-1 py-3 rounded-2xl text-sm font-bold bg-rose-500 hover:bg-rose-600 text-white shadow-soft disabled:opacity-50"
                >
                  {busyKey === `delete-${deletePoolModal.pool.id}`
                    ? "Deleting..."
                    : deletePoolModal.mode === "reverse_all"
                      ? "Reverse & Delete"
                      : "Delete Pool"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
