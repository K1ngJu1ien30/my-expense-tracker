"use client";

import { useState, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Plus,
  Users,
  Check,
  Clock,
} from "lucide-react";
import Link from "next/link";
import {
  useAccounts,
  useAuthPrefs,
  useLedger,
  useSharedPoolsContext,
  useUIActions,
} from "@/lib/context";
import { NativeHaptics } from "@/lib/haptics";
import {
  computeCycleSplitCents,
  computePoolSchedulePreview,
  hasActivePoolReserve,
} from "@/lib/sharedPools";
import { convertCurrencySafe } from "@/lib/balance";
import { formatLocalDate, isValidUuid, roundCurrency } from "@/lib/utils";
import type { PoolFundingMode, SharedPool, SharedPoolMember } from "@/lib/types";
import PoolCard from "@/components/shared-pools/PoolCard";

const CreatePoolModal = dynamic(() => import("@/components/shared-pools/CreatePoolModal"), { ssr: false });
const DepositPoolModal = dynamic(() => import("@/components/shared-pools/PoolActionModals").then((m) => m.DepositPoolModal), { ssr: false });
const PrefundPoolModal = dynamic(() => import("@/components/shared-pools/PoolActionModals").then((m) => m.PrefundPoolModal), { ssr: false });
const LogCycleModal = dynamic(() => import("@/components/shared-pools/PoolActionModals").then((m) => m.LogCycleModal), { ssr: false });
const EditPoolSettingsModal = dynamic(() => import("@/components/shared-pools/PoolManageModals").then((m) => m.EditPoolSettingsModal), { ssr: false });
const DeletePoolModal = dynamic(() => import("@/components/shared-pools/PoolManageModals").then((m) => m.DeletePoolModal), { ssr: false });

type TabType = "active" | "completed";

export default function SharedPoolsPage() {
  const { currency, exchangeRates, accentColor, formatCurrency, isSharedPoolsEnabled } = useAuthPrefs();
  const { accountObjects, categories } = useAccounts();
  const { addTransaction } = useLedger();
  const { triggerToast, confirmAction, openCreditCardPayment } = useUIActions();
  const {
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
  } = useSharedPoolsContext();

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
      <div className="p-4 sm:p-6 animate-in fade-in duration-500 space-y-5 pb-6 md:pb-8 max-w-2xl mx-auto">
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
    <div className="p-4 sm:p-6 animate-in fade-in duration-500 space-y-5 pb-6 md:pb-8 max-w-4xl mx-auto">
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
            const cycles = sharedPoolCycles
              .filter((c) => c.poolId === pool.id)
              .sort((a, b) => b.cycleNumber - a.cycleNumber);

            return (
              <PoolCard
                key={pool.id}
                pool={pool}
                holdingAcc={holdingAcc}
                billingAcc={billingAcc}
                poolCur={poolCur}
                members={members}
                cycles={cycles}
                isHistoryExpanded={Boolean(expandedHistoryPoolIds[pool.id])}
                busyKey={busyKey}
                accentColor={accentColor}
                formatCurrency={formatCurrency}
                onToggleHistory={() =>
                  setExpandedHistoryPoolIds((prev) => ({
                    ...prev,
                    [pool.id]: !prev[pool.id],
                  }))
                }
                onOpenEdit={() =>
                  setEditPoolModal({
                    pool,
                    name: pool.name,
                    category: pool.category,
                    billingDay: String(pool.billingDay),
                    newCost: pool.totalCycleCost.toFixed(2),
                    adjustExpectations: true,
                  })
                }
                onDelete={(hasAnyActivity, paidMembersCount) =>
                  handleDeletePool(pool, hasAnyActivity, paidMembersCount)
                }
                onOpenPrefund={(selfMember) => openPrefundModal(pool, selfMember)}
                onOpenDeposit={(member) => openDepositModal(pool, member)}
                onOpenCycle={() => openCycleModal(pool)}
                onSettleBilling={(lastCycleCost) => handleSettleBilling(pool, lastCycleCost)}
                onUndoLastCycle={() => handleUndoLastCycle(pool)}
              />
            );
          })}
        </div>
      )}

      {/* ─── CREATE POOL MODAL ──────────────────────────────────────────────── */}
      <AnimatePresence>
        {showCreateModal && (
          <CreatePoolModal
            poolName={poolName}
            setPoolName={setPoolName}
            poolCategory={poolCategory}
            setPoolCategory={setPoolCategory}
            holdingAccountId={holdingAccountId}
            setHoldingAccountId={setHoldingAccountId}
            billingAccountId={billingAccountId}
            setBillingAccountId={setBillingAccountId}
            fundingMode={fundingMode}
            setFundingMode={setFundingMode}
            cycleCost={cycleCost}
            setCycleCost={setCycleCost}
            cyclesTotal={cyclesTotal}
            setCyclesTotal={setCyclesTotal}
            totalMembers={totalMembers}
            setTotalMembers={setTotalMembers}
            userSlots={userSlots}
            setUserSlots={setUserSlots}
            billingDay={billingDay}
            setBillingDay={setBillingDay}
            friendInputs={friendInputs}
            setFriendInputs={setFriendInputs}
            syncFriendListSize={syncFriendListSize}
            categories={categories}
            liquidAccounts={liquidAccounts}
            activeAccounts={activeAccounts}
            accountById={accountById}
            currency={currency}
            accentColor={accentColor}
            createPreview={createPreview}
            busyKey={busyKey}
            formatCurrency={formatCurrency}
            onClose={() => setShowCreateModal(false)}
            onSubmit={handleCreateSubmit}
          />
        )}
      </AnimatePresence>

      {/* ─── MARK PAID (FRIEND DEPOSIT) MODAL ───────────────────────────────── */}
      <AnimatePresence>
        {depositModal && (
          <DepositPoolModal
            depositModal={depositModal}
            setDepositModal={setDepositModal}
            accountById={accountById}
            accentColor={accentColor}
            busyKey={busyKey}
            onConfirm={handleConfirmDeposit}
          />
        )}
      </AnimatePresence>

      {/* ─── FUND MY SHARE MODAL ────────────────────────────────────────────── */}
      <AnimatePresence>
        {prefundModal && (
          <PrefundPoolModal
            prefundModal={prefundModal}
            setPrefundModal={setPrefundModal}
            liquidAccounts={liquidAccounts}
            accountById={accountById}
            accentColor={accentColor}
            busyKey={busyKey}
            onConfirm={handleConfirmPrefund}
          />
        )}
      </AnimatePresence>

      {/* ─── LOG MONTHLY BILLING CYCLE MODAL ────────────────────────────────── */}
      <AnimatePresence>
        {cycleModal && cycleModalSplit && (
          <LogCycleModal
            cycleModal={cycleModal}
            setCycleModal={setCycleModal}
            cycleModalSplit={cycleModalSplit}
            accountById={accountById}
            currency={currency}
            accentColor={accentColor}
            busyKey={busyKey}
            formatCurrency={formatCurrency}
            onConfirm={handleConfirmCycle}
          />
        )}
      </AnimatePresence>

      {/* ─── EDIT POOL SETTINGS MODAL ───────────────────────────────────────── */}
      <AnimatePresence>
        {editPoolModal && (
          <EditPoolSettingsModal
            editPoolModal={editPoolModal}
            setEditPoolModal={setEditPoolModal}
            categories={categories}
            accentColor={accentColor}
            busyKey={busyKey}
            onConfirm={handleConfirmEditPool}
          />
        )}
      </AnimatePresence>

      {/* ─── TWO-MODE DELETE POOL MODAL ─────────────────────────────────────── */}
      <AnimatePresence>
        {deletePoolModal && (
          <DeletePoolModal
            deletePoolModal={deletePoolModal}
            setDeletePoolModal={setDeletePoolModal}
            busyKey={busyKey}
            onConfirm={handleConfirmDeleteWithActivity}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
