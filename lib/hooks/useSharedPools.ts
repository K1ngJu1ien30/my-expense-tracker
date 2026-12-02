"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { MutableRefObject } from "react";
import type { Session } from "@supabase/supabase-js";
import localforage from "localforage";
import { supabase } from "../supabase";
import type {
  Account,
  PoolFundingMode,
  RawSharedPoolCycleRow,
  RawSharedPoolMemberRow,
  RawSharedPoolRow,
  SharedPool,
  SharedPoolCycle,
  SharedPoolMember,
  Transaction,
} from "../types";
import {
  getUserSharedPoolCyclesKey,
  getUserSharedPoolMembersKey,
  getUserSharedPoolsKey,
} from "../cacheKeys";
import { formatLocalDate, isValidUuid, roundCurrency } from "../utils";
import {
  removeCachedTransactionById,
  upsertCachedTransactions,
  upsertTransactionSorted,
  type LocalTxTracker,
} from "../txCache";

export type SharedPoolsDeps = {
  session: Session | null;
  enabled?: boolean;
  isOfflineRef: MutableRefObject<boolean>;
  localTxTracker?: LocalTxTracker;
  accountObjects: Account[];
  setTransactions?: (val: Transaction[] | ((prev: Transaction[]) => Transaction[])) => void;
  triggerToast: (msg: string) => void;
};

function mapPoolRow(r: RawSharedPoolRow): SharedPool {
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name,
    category: r.category || "Subs",
    holdingAccountId: r.holding_account_id,
    billingAccountId: r.billing_account_id,
    fundingMode: r.funding_mode || "full_prefund",
    totalCycleCost: Number(r.total_cycle_cost || 0),
    totalMembers: Number(r.total_members || 2),
    userSlots: Number(r.user_slots || 1),
    cyclesTotal: Number(r.cycles_total || 12),
    cyclesCompleted: Number(r.cycles_completed || 0),
    billingDay: Number(r.billing_day || 1),
    friendsReserveBalance: Number(r.friends_reserve_balance || 0),
    userPrefundBalance: Number(r.user_prefund_balance || 0),
    status: r.status || "collecting",
    lastBilledAt: r.last_billed_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapMemberRow(r: RawSharedPoolMemberRow): SharedPoolMember {
  return {
    id: r.id,
    poolId: r.pool_id,
    userId: r.user_id,
    memberName: r.member_name,
    slots: Number(r.slots || 1),
    expectedAmount: Number(r.expected_amount || 0),
    paidAmount: Number(r.paid_amount || 0),
    isSelf: Boolean(r.is_self),
    paidAt: r.paid_at ?? null,
    transactionId: r.transaction_id ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapCycleRow(r: RawSharedPoolCycleRow): SharedPoolCycle {
  return {
    id: r.id,
    poolId: r.pool_id,
    userId: r.user_id,
    cycleNumber: Number(r.cycle_number || 1),
    billingDate: r.billing_date,
    cycleCost: Number(r.cycle_cost || 0),
    userShare: Number(r.user_share || 0),
    friendsShare: Number(r.friends_share || 0),
    friendsReserveDeducted: Number(r.friends_reserve_deducted || 0),
    userPrefundDeducted: Number(r.user_prefund_deducted || 0),
    personalTxId: r.personal_tx_id ?? null,
    drawdownTxId: r.drawdown_tx_id ?? null,
    createdAt: r.created_at,
  };
}

function normalizeRpcTx(raw: Record<string, unknown>): Transaction {
  return {
    ...(raw as Transaction),
    amount: Number(raw.amount || 0),
    date: String(raw.date || new Date().toISOString()),
  };
}

const isMissingTableOrColumnError = (code?: string) =>
  code === "42P01" || code === "42703" || code === "PGRST205" || code === "PGRST204";

const isMissingRpcError = (code?: string) =>
  code === "42883" || code === "PGRST202";

export type DeleteSharedPoolMode = "empty_only" | "keep_history" | "reverse_all";

export function useSharedPools(deps: SharedPoolsDeps) {
  const {
    session,
    enabled = true,
    isOfflineRef,
    localTxTracker,
    accountObjects,
    setTransactions,
    triggerToast,
  } = deps;

  const userId = session?.user?.id;
  const [sharedPools, setSharedPools] = useState<SharedPool[]>([]);
  const [sharedPoolMembers, setSharedPoolMembers] = useState<SharedPoolMember[]>([]);
  const [sharedPoolCycles, setSharedPoolCycles] = useState<SharedPoolCycle[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const poolsKey = getUserSharedPoolsKey(userId);
  const membersKey = getUserSharedPoolMembersKey(userId);
  const cyclesKey = getUserSharedPoolCyclesKey(userId);

  const poolsRef = useRef(sharedPools);
  const membersRef = useRef(sharedPoolMembers);
  const cyclesRef = useRef(sharedPoolCycles);
  const activeUserIdRef = useRef(userId);
  const lastLoadedUserIdRef = useRef<string | undefined>(undefined);
  const inFlightLoadRef = useRef<{ userId: string; promise: Promise<void> } | null>(null);

  useEffect(() => {
    poolsRef.current = sharedPools;
  }, [sharedPools]);
  useEffect(() => {
    membersRef.current = sharedPoolMembers;
  }, [sharedPoolMembers]);
  useEffect(() => {
    cyclesRef.current = sharedPoolCycles;
  }, [sharedPoolCycles]);
  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  const commitPoolUpdate = useCallback(
    (updatedPool: SharedPool) => {
      const next = [
        updatedPool,
        ...poolsRef.current.filter((p) => p.id !== updatedPool.id),
      ].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      poolsRef.current = next;
      setSharedPools(next);
      void localforage.setItem(poolsKey, next).catch(() => { });
    },
    [poolsKey]
  );

  const commitMemberUpdate = useCallback(
    (updatedMember: SharedPoolMember) => {
      const next = membersRef.current.some((m) => m.id === updatedMember.id)
        ? membersRef.current.map((m) => (m.id === updatedMember.id ? updatedMember : m))
        : [...membersRef.current, updatedMember];
      membersRef.current = next;
      setSharedPoolMembers(next);
      void localforage.setItem(membersKey, next).catch(() => { });
    },
    [membersKey]
  );

  const commitMembersForPool = useCallback(
    (poolId: string, updatedPoolMembers: SharedPoolMember[]) => {
      const others = membersRef.current.filter((m) => m.poolId !== poolId);
      const next = [...others, ...updatedPoolMembers];
      membersRef.current = next;
      setSharedPoolMembers(next);
      void localforage.setItem(membersKey, next).catch(() => { });
    },
    [membersKey]
  );

  const commitCycleInsert = useCallback(
    (newCycle: SharedPoolCycle) => {
      const next = [
        newCycle,
        ...cyclesRef.current.filter((c) => c.id !== newCycle.id),
      ].sort((a, b) => b.cycleNumber - a.cycleNumber);
      cyclesRef.current = next;
      setSharedPoolCycles(next);
      void localforage.setItem(cyclesKey, next).catch(() => { });
    },
    [cyclesKey]
  );

  const commitLedgerTransactions = useCallback(
    (txs: Transaction[]) => {
      if (!userId || txs.length === 0) return;
      for (const tx of txs) {
        if (localTxTracker) {
          localTxTracker.recordStart(tx.id, { tx, inFlight: false });
        }
        if (setTransactions) {
          setTransactions((prev) => upsertTransactionSorted(prev, tx));
        }
      }
      void upsertCachedTransactions(userId, txs);
    },
    [userId, localTxTracker, setTransactions]
  );

  // ─── 1. Load from IndexedDB cache & Supabase ──────────────────────────────
  const loadData = useCallback(async () => {
    if (!userId) {
      lastLoadedUserIdRef.current = undefined;
      inFlightLoadRef.current = null;
      poolsRef.current = [];
      membersRef.current = [];
      cyclesRef.current = [];
      setSharedPools([]);
      setSharedPoolMembers([]);
      setSharedPoolCycles([]);
      setIsLoading(false);
      return;
    }

    if (!enabled) {
      setIsLoading(false);
      return;
    }

    if (inFlightLoadRef.current && inFlightLoadRef.current.userId === userId) {
      return inFlightLoadRef.current.promise;
    }

    const isNewUser = lastLoadedUserIdRef.current !== userId;
    if (isNewUser) {
      lastLoadedUserIdRef.current = userId;
      poolsRef.current = [];
      membersRef.current = [];
      cyclesRef.current = [];
      setSharedPools([]);
      setSharedPoolMembers([]);
      setSharedPoolCycles([]);
      setIsLoading(true);
    }

    const run = async () => {
      if (isNewUser) {
        try {
          const [localPools, localMembers, localCycles] = await Promise.all([
            localforage.getItem<SharedPool[]>(poolsKey),
            localforage.getItem<SharedPoolMember[]>(membersKey),
            localforage.getItem<SharedPoolCycle[]>(cyclesKey),
          ]);

          if (activeUserIdRef.current !== userId) return;

          if (Array.isArray(localPools)) {
            poolsRef.current = localPools;
            setSharedPools(localPools);
          }
          if (Array.isArray(localMembers)) {
            membersRef.current = localMembers;
            setSharedPoolMembers(localMembers);
          }
          if (Array.isArray(localCycles)) {
            cyclesRef.current = localCycles;
            setSharedPoolCycles(localCycles);
          }
        } catch (err) {
          console.warn("[SharedPools] Failed to read local cache:", err);
        }
      }

      if (!isOfflineRef.current) {
        try {
          const [poolsRes, membersRes, cyclesRes] = await Promise.all([
            supabase
              .from("shared_pools")
              .select("*")
              .eq("user_id", userId)
              .order("created_at", { ascending: false }),
            supabase
              .from("shared_pool_members")
              .select("*")
              .eq("user_id", userId)
              .order("is_self", { ascending: false })
              .order("created_at", { ascending: true }),
            supabase
              .from("shared_pool_cycles")
              .select("*")
              .eq("user_id", userId)
              .order("cycle_number", { ascending: false }),
          ]);

          if (activeUserIdRef.current !== userId) return;

          if (!poolsRes.error && Array.isArray(poolsRes.data)) {
            const mapped = (poolsRes.data as RawSharedPoolRow[]).map(mapPoolRow);
            poolsRef.current = mapped;
            setSharedPools(mapped);
            void localforage.setItem(poolsKey, mapped).catch(() => { });
          } else if (poolsRes.error && !isMissingTableOrColumnError(poolsRes.error.code)) {
            console.warn("[SharedPools] Failed to fetch pools:", poolsRes.error);
          }

          if (!membersRes.error && Array.isArray(membersRes.data)) {
            const mapped = (membersRes.data as RawSharedPoolMemberRow[]).map(mapMemberRow);
            membersRef.current = mapped;
            setSharedPoolMembers(mapped);
            void localforage.setItem(membersKey, mapped).catch(() => { });
          } else if (membersRes.error && !isMissingTableOrColumnError(membersRes.error.code)) {
            console.warn("[SharedPools] Failed to fetch pool members:", membersRes.error);
          }

          if (!cyclesRes.error && Array.isArray(cyclesRes.data)) {
            const mapped = (cyclesRes.data as RawSharedPoolCycleRow[]).map(mapCycleRow);
            cyclesRef.current = mapped;
            setSharedPoolCycles(mapped);
            void localforage.setItem(cyclesKey, mapped).catch(() => { });
          } else if (cyclesRes.error && !isMissingTableOrColumnError(cyclesRes.error.code)) {
            console.warn("[SharedPools] Failed to fetch pool cycles:", cyclesRes.error);
          }
        } catch (err) {
          console.warn("[SharedPools] Cloud sync error (keeping cached data):", err);
        }
      }

      if (activeUserIdRef.current === userId) {
        setIsLoading(false);
      }
    };

    const promise = run().finally(() => {
      if (inFlightLoadRef.current?.promise === promise) {
        inFlightLoadRef.current = null;
      }
    });
    inFlightLoadRef.current = { userId, promise };
    return promise;
  }, [userId, enabled, isOfflineRef, poolsKey, membersKey, cyclesKey]);

  useEffect(() => {
    void Promise.resolve().then(() => loadData());
  }, [loadData]);

  // ─── 2. Create Shared Pool ────────────────────────────────────────────────
  const createSharedPool = useCallback(
    async (params: {
      name: string;
      category: string;
      holdingAccountId: string;
      billingAccountId: string;
      fundingMode: PoolFundingMode;
      totalCycleCost: number;
      totalMembers: number;
      userSlots: number;
      cyclesTotal: number;
      billingDay: number;
      friends: Array<{ name: string; slots: number }>;
    }): Promise<{ success: boolean; pool?: SharedPool; error?: string }> => {
      if (isOfflineRef.current) {
        return { success: false, error: "Creating a Shared Pool requires an active internet connection." };
      }
      if (!userId) {
        return { success: false, error: "Authentication required." };
      }

      const name = params.name.trim();
      if (!name) return { success: false, error: "Pool name is required." };

      const cost = roundCurrency(Number(params.totalCycleCost));
      if (!Number.isFinite(cost) || cost <= 0) {
        return { success: false, error: "Monthly cycle cost must be greater than zero." };
      }

      const totalMembers = Math.floor(params.totalMembers);
      const userSlots = Math.floor(params.userSlots);
      const cyclesTotal = Math.floor(params.cyclesTotal);
      const billingDay = Math.min(31, Math.max(1, Math.floor(params.billingDay || 1)));

      if (totalMembers < 2) return { success: false, error: "Total slots must be at least 2." };
      if (userSlots < 1 || userSlots >= totalMembers) {
        return { success: false, error: "Your slots must be between 1 and total slots - 1." };
      }
      if (cyclesTotal < 1) return { success: false, error: "Total cycles must be at least 1." };

      const friendsSlotSum = params.friends.reduce((s, f) => s + Math.max(1, Math.floor(f.slots)), 0);
      if (friendsSlotSum !== totalMembers - userSlots) {
        return {
          success: false,
          error: `Friend slots (${friendsSlotSum}) must equal remaining slots (${totalMembers - userSlots}).`,
        };
      }

      const holdingAcc = accountObjects.find((a) => a.id === params.holdingAccountId);
      const billingAcc = accountObjects.find((a) => a.id === params.billingAccountId);
      if (!holdingAcc || !isValidUuid(holdingAcc.id)) {
        return { success: false, error: "Select a valid synced holding account." };
      }
      if (holdingAcc.kind === "credit_card" || holdingAcc.kind === "investment") {
        return { success: false, error: "Holding account must be a liquid cash/bank/ewallet/savings account." };
      }
      if (!billingAcc || !isValidUuid(billingAcc.id)) {
        return { success: false, error: "Select a valid synced billing account." };
      }

      const holdingCur = (holdingAcc.currencyCode || "RM").trim().toUpperCase();
      const billingCur = (billingAcc.currencyCode || "RM").trim().toUpperCase();
      if (holdingCur !== billingCur) {
        return {
          success: false,
          error: `Holding account (${holdingCur}) and billing account (${billingCur}) must use the same currency.`,
        };
      }

      const poolId = crypto.randomUUID();
      const poolRow = {
        id: poolId,
        user_id: userId,
        name,
        category: params.category.trim() || "Subs",
        holding_account_id: holdingAcc.id,
        billing_account_id: billingAcc.id,
        funding_mode: params.fundingMode,
        total_cycle_cost: cost,
        total_members: totalMembers,
        user_slots: userSlots,
        cycles_total: cyclesTotal,
        cycles_completed: 0,
        billing_day: billingDay,
        friends_reserve_balance: 0,
        user_prefund_balance: 0,
        status: "collecting" as const,
      };

      const totalPoolCostCents = Math.round(cost * 100) * cyclesTotal;
      const memberRows: Array<{
        id: string;
        pool_id: string;
        user_id: string;
        member_name: string;
        slots: number;
        expected_amount: number;
        paid_amount: number;
        is_self: boolean;
      }> = [];

      if (params.fundingMode === "full_prefund") {
        const expectedSelfCents = Math.round((totalPoolCostCents * userSlots) / totalMembers);
        memberRows.push({
          id: crypto.randomUUID(),
          pool_id: poolId,
          user_id: userId,
          member_name: "Me (My Share)",
          slots: userSlots,
          expected_amount: expectedSelfCents / 100,
          paid_amount: 0,
          is_self: true,
        });
      }

      params.friends.forEach((f, idx) => {
        const slots = Math.max(1, Math.floor(f.slots));
        const expectedFriendCents = Math.round((totalPoolCostCents * slots) / totalMembers);
        memberRows.push({
          id: crypto.randomUUID(),
          pool_id: poolId,
          user_id: userId,
          member_name: f.name.trim() || `Friend ${idx + 1}`,
          slots,
          expected_amount: expectedFriendCents / 100,
          paid_amount: 0,
          is_self: false,
        });
      });

      try {
        const { data: insertedPool, error: poolErr } = await supabase
          .from("shared_pools")
          .insert(poolRow)
          .select()
          .single();

        if (poolErr || !insertedPool) {
          if (isMissingTableOrColumnError(poolErr?.code)) {
            return {
              success: false,
              error: "Database migration required: please apply 017_shared_pools.sql in Supabase first.",
            };
          }
          return { success: false, error: poolErr?.message || "Failed to create shared pool." };
        }

        const { data: insertedMembers, error: memErr } = await supabase
          .from("shared_pool_members")
          .insert(memberRows)
          .select();

        if (memErr) {
          await supabase.from("shared_pools").delete().eq("id", poolId).eq("user_id", userId);
          return { success: false, error: memErr.message || "Failed to create pool members." };
        }

        const mappedPool = mapPoolRow(insertedPool as RawSharedPoolRow);
        const mappedMembers = ((insertedMembers || []) as RawSharedPoolMemberRow[]).map(mapMemberRow);

        commitPoolUpdate(mappedPool);
        commitMembersForPool(poolId, mappedMembers);
        triggerToast(`Created Shared Pool "${name}"`);
        return { success: true, pool: mappedPool };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : "Failed to create shared pool.",
        };
      }
    },
    [isOfflineRef, userId, accountObjects, commitPoolUpdate, commitMembersForPool, triggerToast]
  );

  // ─── 3. Record Friend Deposit ─────────────────────────────────────────────
  const recordPoolMemberPayment = useCallback(
    async (params: {
      poolId: string;
      memberId: string;
      amount: number;
      paymentDate?: string;
      note?: string;
      operationId?: string;
    }): Promise<{ success: boolean; error?: string }> => {
      if (isOfflineRef.current) {
        return { success: false, error: "Recording pool deposits requires an active internet connection." };
      }
      if (!userId) return { success: false, error: "Authentication required." };

      const amount = roundCurrency(Number(params.amount));
      if (!Number.isFinite(amount) || amount <= 0) {
        return { success: false, error: "Deposit amount must be positive." };
      }

      const operationId = params.operationId || crypto.randomUUID();
      const paymentDate = params.paymentDate?.trim() || formatLocalDate();

      try {
        const { data, error } = await supabase.rpc("record_pool_member_payment", {
          p_operation_id: operationId,
          p_pool_id: params.poolId,
          p_member_id: params.memberId,
          p_amount: amount,
          p_payment_date: paymentDate,
          p_note: params.note?.trim() || null,
        });

        if (error) {
          if (isMissingRpcError(error.code)) {
            return { success: false, error: "Please apply Migration 017 (017_shared_pools.sql) in Supabase first." };
          }
          return { success: false, error: error.message };
        }

        const res = data as {
          success?: boolean;
          pool?: RawSharedPoolRow;
          member?: RawSharedPoolMemberRow;
          transaction?: Record<string, unknown>;
        };
        if (!res?.success) return { success: false, error: "Deposit rejected by server." };

        if (res.pool) commitPoolUpdate(mapPoolRow(res.pool));
        if (res.member) commitMemberUpdate(mapMemberRow(res.member));
        if (res.transaction) commitLedgerTransactions([normalizeRpcTx(res.transaction)]);

        return { success: true };
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : "Deposit failed." };
      }
    },
    [isOfflineRef, userId, commitPoolUpdate, commitMemberUpdate, commitLedgerTransactions]
  );

  // ─── 4. Record Self Pre-Fund ──────────────────────────────────────────────
  const recordPoolSelfPrefund = useCallback(
    async (params: {
      poolId: string;
      sourceAccountId: string;
      amount: number;
      paymentDate?: string;
      note?: string;
      operationId?: string;
    }): Promise<{ success: boolean; error?: string }> => {
      if (isOfflineRef.current) {
        return { success: false, error: "Pre-funding your share requires an active internet connection." };
      }
      if (!userId) return { success: false, error: "Authentication required." };

      const amount = roundCurrency(Number(params.amount));
      if (!Number.isFinite(amount) || amount <= 0) {
        return { success: false, error: "Prefund amount must be positive." };
      }
      if (!isValidUuid(params.sourceAccountId)) {
        return { success: false, error: "Select a valid source account." };
      }

      const operationId = params.operationId || crypto.randomUUID();
      const paymentDate = params.paymentDate?.trim() || formatLocalDate();

      try {
        const { data, error } = await supabase.rpc("record_pool_self_prefund", {
          p_operation_id: operationId,
          p_pool_id: params.poolId,
          p_source_account_id: params.sourceAccountId,
          p_amount: amount,
          p_payment_date: paymentDate,
          p_note: params.note?.trim() || null,
        });

        if (error) {
          if (isMissingRpcError(error.code)) {
            return { success: false, error: "Please apply Migration 017 (017_shared_pools.sql) in Supabase first." };
          }
          return { success: false, error: error.message };
        }

        const res = data as {
          success?: boolean;
          pool?: RawSharedPoolRow;
          member?: RawSharedPoolMemberRow | null;
          transaction?: Record<string, unknown> | null;
        };
        if (!res?.success) return { success: false, error: "Prefund rejected by server." };

        if (res.pool) commitPoolUpdate(mapPoolRow(res.pool));
        if (res.member) commitMemberUpdate(mapMemberRow(res.member));
        if (res.transaction) commitLedgerTransactions([normalizeRpcTx(res.transaction)]);

        return { success: true };
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : "Prefund failed." };
      }
    },
    [isOfflineRef, userId, commitPoolUpdate, commitMemberUpdate, commitLedgerTransactions]
  );

  // ─── 5. Log Monthly Billing Cycle ─────────────────────────────────────────
  const logSharedPoolCycle = useCallback(
    async (params: {
      poolId: string;
      billingDate?: string;
      overrideCost?: number | null;
      note?: string;
      operationId?: string;
    }): Promise<{ success: boolean; cycle?: SharedPoolCycle; error?: string }> => {
      if (isOfflineRef.current) {
        return { success: false, error: "Logging a pool billing cycle requires an active internet connection." };
      }
      if (!userId) return { success: false, error: "Authentication required." };

      const operationId = params.operationId || crypto.randomUUID();
      const billingDate = params.billingDate?.trim() || formatLocalDate();
      const overrideCost =
        params.overrideCost !== undefined && params.overrideCost !== null
          ? roundCurrency(Number(params.overrideCost))
          : null;

      try {
        const { data, error } = await supabase.rpc("log_shared_pool_cycle", {
          p_operation_id: operationId,
          p_pool_id: params.poolId,
          p_billing_date: billingDate,
          p_override_cost: overrideCost,
          p_note: params.note?.trim() || null,
        });

        if (error) {
          if (isMissingRpcError(error.code)) {
            return { success: false, error: "Please apply Migration 017 (017_shared_pools.sql) in Supabase first." };
          }
          return { success: false, error: error.message };
        }

        const res = data as {
          success?: boolean;
          pool?: RawSharedPoolRow;
          cycle?: RawSharedPoolCycleRow;
          transactions?: Array<Record<string, unknown>>;
        };
        if (!res?.success) return { success: false, error: "Failed to log billing cycle." };

        let mappedCycle: SharedPoolCycle | undefined;
        if (res.pool) commitPoolUpdate(mapPoolRow(res.pool));
        if (res.cycle) {
          mappedCycle = mapCycleRow(res.cycle);
          commitCycleInsert(mappedCycle);
        }
        if (Array.isArray(res.transactions) && res.transactions.length > 0) {
          commitLedgerTransactions(res.transactions.map(normalizeRpcTx));
        }

        return { success: true, cycle: mappedCycle };
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : "Failed to log cycle." };
      }
    },
    [isOfflineRef, userId, commitPoolUpdate, commitCycleInsert, commitLedgerTransactions]
  );

  // ─── 6. Undo Last Billing Cycle ───────────────────────────────────────────
  const undoLastSharedPoolCycle = useCallback(
    async (poolId: string): Promise<{ success: boolean; error?: string }> => {
      if (isOfflineRef.current) {
        return { success: false, error: "Undoing a cycle requires an active internet connection." };
      }
      if (!userId) return { success: false, error: "Authentication required." };

      try {
        const { data, error } = await supabase.rpc("undo_last_shared_pool_cycle", {
          p_pool_id: poolId,
        });

        if (error) {
          if (isMissingRpcError(error.code)) {
            return { success: false, error: "Please apply Migration 017 (017_shared_pools.sql) in Supabase first." };
          }
          return { success: false, error: error.message };
        }

        const res = data as {
          success?: boolean;
          undone_cycle_id?: string;
          deleted_tx_ids?: string[];
          pool?: RawSharedPoolRow;
        };
        if (!res?.success) return { success: false, error: "Unable to undo cycle." };

        if (res.pool) commitPoolUpdate(mapPoolRow(res.pool));

        if (res.undone_cycle_id) {
          const nextCycles = cyclesRef.current.filter((c) => c.id !== res.undone_cycle_id);
          cyclesRef.current = nextCycles;
          setSharedPoolCycles(nextCycles);
          void localforage.setItem(cyclesKey, nextCycles).catch(() => { });
        }

        if (Array.isArray(res.deleted_tx_ids) && res.deleted_tx_ids.length > 0) {
          const delSet = new Set(res.deleted_tx_ids);
          const nowIso = new Date().toISOString();
          for (const txId of delSet) {
            if (localTxTracker) {
              localTxTracker.recordStart(txId, { deletedAt: nowIso, inFlight: false });
            }
            void removeCachedTransactionById(userId, txId);
          }
          if (setTransactions) {
            setTransactions((prev) =>
              prev.map((t) => (delSet.has(t.id) ? { ...t, deleted_at: nowIso, pool_id: null } : t))
            );
          }
        }

        return { success: true };
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : "Undo failed." };
      }
    },
    [isOfflineRef, userId, commitPoolUpdate, cyclesKey, localTxTracker, setTransactions]
  );

  // ─── 7. Mid-Year Cost / Price Hike Update ─────────────────────────────────
  const updateSharedPoolCost = useCallback(
    async (params: {
      poolId: string;
      newCycleCost: number;
      adjustMemberExpectations?: boolean;
    }): Promise<{ success: boolean; error?: string }> => {
      if (isOfflineRef.current) {
        return { success: false, error: "Updating pool pricing requires an active internet connection." };
      }
      if (!userId) return { success: false, error: "Authentication required." };

      const newCost = roundCurrency(Number(params.newCycleCost));
      if (!Number.isFinite(newCost) || newCost <= 0) {
        return { success: false, error: "New cycle cost must be positive." };
      }

      try {
        const { data, error } = await supabase.rpc("update_shared_pool_cost", {
          p_pool_id: params.poolId,
          p_new_cycle_cost: newCost,
          p_adjust_member_expectations: params.adjustMemberExpectations ?? true,
        });

        if (error) {
          if (isMissingRpcError(error.code)) {
            return { success: false, error: "Please apply Migration 017 (017_shared_pools.sql) in Supabase first." };
          }
          return { success: false, error: error.message };
        }

        const res = data as {
          success?: boolean;
          pool?: RawSharedPoolRow;
          members?: RawSharedPoolMemberRow[];
        };
        if (!res?.success) return { success: false, error: "Failed to update pool cost." };

        if (res.pool) commitPoolUpdate(mapPoolRow(res.pool));
        if (Array.isArray(res.members)) {
          commitMembersForPool(params.poolId, res.members.map(mapMemberRow));
        }

        return { success: true };
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : "Failed to update pool cost." };
      }
    },
    [isOfflineRef, userId, commitPoolUpdate, commitMembersForPool]
  );

  // ─── 7b. Update Pool Settings (Name, Category, Billing Day, Cycle Cost) ──
  const updateSharedPoolSettings = useCallback(
    async (params: {
      poolId: string;
      name?: string;
      category?: string;
      billingDay?: number;
      newCycleCost?: number;
      adjustMemberExpectations?: boolean;
    }): Promise<{ success: boolean; error?: string }> => {
      if (isOfflineRef.current) {
        return { success: false, error: "Updating pool settings requires an active internet connection." };
      }
      if (!userId) return { success: false, error: "Authentication required." };

      const trimmedName = params.name !== undefined ? params.name.trim() : undefined;
      if (trimmedName !== undefined && !trimmedName) {
        return { success: false, error: "Pool name cannot be empty." };
      }

      const trimmedCategory = params.category !== undefined ? params.category.trim() : undefined;

      let billingDay: number | undefined;
      if (params.billingDay !== undefined) {
        billingDay = Math.floor(Number(params.billingDay));
        if (!Number.isFinite(billingDay) || billingDay < 1 || billingDay > 31) {
          return { success: false, error: "Billing day must be between 1 and 31." };
        }
      }

      let newCost: number | undefined;
      if (params.newCycleCost !== undefined) {
        newCost = roundCurrency(Number(params.newCycleCost));
        if (!Number.isFinite(newCost) || newCost <= 0) {
          return { success: false, error: "New cycle cost must be positive." };
        }
      }

      try {
        const { data, error } = await supabase.rpc("update_shared_pool_settings", {
          p_pool_id: params.poolId,
          p_name: trimmedName ?? null,
          p_category: trimmedCategory ?? null,
          p_billing_day: billingDay ?? null,
          p_new_cycle_cost: newCost ?? null,
          p_adjust_member_expectations: params.adjustMemberExpectations ?? true,
        });

        if (error) {
          // Graceful fallback if Migration 019 hasn't been applied yet
          if (isMissingRpcError(error.code)) {
            const existingPool = poolsRef.current.find((p) => p.id === params.poolId);
            const patch: Record<string, unknown> = {
              updated_at: new Date().toISOString(),
            };
            if (trimmedName !== undefined) patch.name = trimmedName;
            if (trimmedCategory !== undefined && trimmedCategory) patch.category = trimmedCategory;
            if (billingDay !== undefined) patch.billing_day = billingDay;

            if (Object.keys(patch).length > 1) {
              const { data: updatedRow, error: updErr } = await supabase
                .from("shared_pools")
                .update(patch)
                .eq("id", params.poolId)
                .eq("user_id", userId)
                .select()
                .single();
              if (updErr) return { success: false, error: updErr.message };
              if (updatedRow) commitPoolUpdate(mapPoolRow(updatedRow as RawSharedPoolRow));
            }

            if (
              newCost !== undefined &&
              existingPool &&
              Math.abs(newCost - existingPool.totalCycleCost) > 0.001
            ) {
              return updateSharedPoolCost({
                poolId: params.poolId,
                newCycleCost: newCost,
                adjustMemberExpectations: params.adjustMemberExpectations,
              });
            }

            return { success: true };
          }
          return { success: false, error: error.message };
        }

        const res = data as {
          success?: boolean;
          pool?: RawSharedPoolRow;
          members?: RawSharedPoolMemberRow[];
        };
        if (!res?.success) return { success: false, error: "Failed to update pool settings." };

        if (res.pool) commitPoolUpdate(mapPoolRow(res.pool));
        if (Array.isArray(res.members)) {
          commitMembersForPool(params.poolId, res.members.map(mapMemberRow));
        }

        return { success: true };
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : "Failed to update pool settings." };
      }
    },
    [isOfflineRef, userId, commitPoolUpdate, commitMembersForPool, updateSharedPoolCost]
  );

  // ─── 8. Delete Pool (Empty or Two-Mode Deletion) ──────────────────────────
  const deleteSharedPool = useCallback(
    async (
      poolId: string,
      mode: DeleteSharedPoolMode = "empty_only"
    ): Promise<{ success: boolean; error?: string }> => {
      if (isOfflineRef.current) {
        return { success: false, error: "Deleting a pool requires an active internet connection." };
      }
      if (!userId) return { success: false, error: "Authentication required." };

      if (mode === "empty_only") {
        const target = poolsRef.current.find((p) => p.id === poolId);
        const hasMembersPaid = membersRef.current.some(
          (m) => m.poolId === poolId && Number(m.paidAmount || 0) > 0
        );
        if (target && (target.cyclesCompleted > 0 || hasMembersPaid)) {
          return {
            success: false,
            error: "Cannot delete a pool with recorded deposits or billing cycles in empty-only mode.",
          };
        }
      }

      try {
        const rpcArgs =
          mode === "empty_only"
            ? { p_pool_id: poolId }
            : { p_pool_id: poolId, p_mode: mode };
        const { data: rpcData, error: rpcErr } = await supabase.rpc("delete_shared_pool", rpcArgs);

        if (rpcErr) {
          if (isMissingRpcError(rpcErr.code)) {
            if (mode !== "empty_only") {
              return {
                success: false,
                error:
                  "Database migration required: please apply Migration 019 (019_shared_pool_edit_and_delete.sql) in Supabase SQL Editor to delete pools with recorded deposits or cycles.",
              };
            }
            const { error: fallbackErr } = await supabase
              .from("shared_pools")
              .delete()
              .eq("id", poolId)
              .eq("user_id", userId);
            if (fallbackErr) return { success: false, error: fallbackErr.message };
          } else {
            return { success: false, error: rpcErr.message };
          }
        }

        const res = rpcData as {
          success?: boolean;
          deleted_tx_ids?: string[];
          detached_tx_ids?: string[];
        } | null;

        if (Array.isArray(res?.deleted_tx_ids) && res.deleted_tx_ids.length > 0) {
          const delSet = new Set(res.deleted_tx_ids);
          const nowIso = new Date().toISOString();
          for (const txId of delSet) {
            if (localTxTracker) {
              localTxTracker.recordStart(txId, { deletedAt: nowIso, inFlight: false });
            }
            void removeCachedTransactionById(userId, txId);
          }
          if (setTransactions) {
            setTransactions((prev) =>
              prev.map((t) => (delSet.has(t.id) ? { ...t, deleted_at: nowIso, pool_id: null } : t))
            );
          }
        } else if (Array.isArray(res?.detached_tx_ids) && res.detached_tx_ids.length > 0) {
          const detachedSet = new Set(res.detached_tx_ids);
          const detachedRows: Transaction[] = [];
          if (setTransactions) {
            setTransactions((prev) =>
              prev.map((t) => {
                if (!detachedSet.has(t.id)) return t;
                const updated = { ...t, pool_id: null };
                detachedRows.push(updated);
                if (localTxTracker) {
                  localTxTracker.recordStart(updated.id, { tx: updated, inFlight: false });
                }
                return updated;
              })
            );
          }
          if (detachedRows.length > 0) {
            void upsertCachedTransactions(userId, detachedRows);
          }
        }

        const nextPools = poolsRef.current.filter((p) => p.id !== poolId);
        const nextMembers = membersRef.current.filter((m) => m.poolId !== poolId);
        const nextCycles = cyclesRef.current.filter((c) => c.poolId !== poolId);

        poolsRef.current = nextPools;
        membersRef.current = nextMembers;
        cyclesRef.current = nextCycles;
        setSharedPools(nextPools);
        setSharedPoolMembers(nextMembers);
        setSharedPoolCycles(nextCycles);

        void Promise.all([
          localforage.setItem(poolsKey, nextPools),
          localforage.setItem(membersKey, nextMembers),
          localforage.setItem(cyclesKey, nextCycles),
        ]).catch(() => { });

        return { success: true };
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : "Delete failed." };
      }
    },
    [isOfflineRef, userId, poolsKey, membersKey, cyclesKey, localTxTracker, setTransactions]
  );

  return {
    sharedPools,
    sharedPoolMembers,
    sharedPoolCycles,
    isLoading,
    createSharedPool,
    recordPoolMemberPayment,
    recordPoolSelfPrefund,
    logSharedPoolCycle,
    undoLastSharedPoolCycle,
    updateSharedPoolCost,
    updateSharedPoolSettings,
    deleteSharedPool,
    refreshSharedPoolsData: loadData,
  };
}
