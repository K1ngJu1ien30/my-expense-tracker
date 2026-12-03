"use client";

import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from "react";
import { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import localforage from "localforage";
import EasterEggOverlays from "@/components/EasterEggOverlays";
import GlobalConfirmDialog from "@/components/GlobalConfirmDialog";
import type {
  Goal,
  Subscription,
  Transaction,
  TransactionSaveResult,
  ToastType,
  ConfirmState,
  PlannerItem,
  Asset,
  AssetLog,
  Account,
  AccountKind,
  CreditCardDetails,
  CreditCardStatement,
  CreditCardPayment,
  CreditCardPaymentAllocation,
  CreditCardPaymentType,
  CardRewardsConfig,
  CashbackDestination,
  CashbackRecord,
  CreditCardPaymentPrefill,
  PoolFundingMode,
  SharedPool,
  SharedPoolMember,
  SharedPoolCycle,
} from "./types";
import { useEasterEggsUI } from "./hooks/useEasterEggsUI";
import { useUIState } from "./hooks/useUIState";
import { useUserPreferences } from "./hooks/useUserPreferences";
import { useAccountsState } from "./hooks/useAccountsState";
import { useSyncState } from "./hooks/useSyncState";
import { useMoneyState } from "./hooks/useMoneyState";
import { usePlanningState } from "./hooks/usePlanningState";
import { useModulesData } from "./hooks/useModulesData";
import { useCreditCardPayments } from "./hooks/useCreditCardPayments";
import { useCashbackRewards } from "./hooks/useCashbackRewards";
import { useSharedPools, type DeleteSharedPoolMode } from "./hooks/useSharedPools";
import { createLocalTxTracker } from "./txCache";

// Re-export for backward compatibility — existing pages import from "@/lib/context".
// Keeping this until we move everything to direct type imports from "@/lib/types".
export type {
  Goal,
  Subscription,
  Transaction,
  TransactionSaveResult,
  ToastType,
  ConfirmState,
  PlannerItem,
  Asset,
  AssetLog,
  Account,
  CreditCardPaymentAllocation,
};

// Configure localforage for IndexedDB.
// Browser-only guard: during Next.js SSR there's no IndexedDB or localStorage,
// so calling this on the server produces a noisy "No available storage method
// found" rejection. We defer config to the client where it actually works.
if (typeof window !== "undefined") {
  localforage.config({
    name: 'tracker',
    storeName: 'app_cache',
    driver: [localforage.INDEXEDDB, localforage.LOCALSTORAGE],
  });
}

type AppContextType = {
  userName: string;
  setUserName: (val: string) => void;
  currency: string;
  setCurrency: (val: string) => void;
  formatCurrency: (amount: number, overrideCurrency?: string) => string;
  exchangeRates: Record<string, number>;
  categories: string[];
  setCategories: (cats: string[]) => void;
  addCategory: (cat: string) => void;
  deleteCategory: (cat: string) => void;
  toast: ToastType;
  triggerToast: (msg: string) => void;
  transactions: Transaction[];
  addTransaction: (tx: Partial<Transaction>) => Promise<TransactionSaveResult>;
  updateTransaction: (id: string, patch: Partial<Transaction>) => Promise<{ success: boolean; error?: string }>;
  deleteTransaction: (id: string) => Promise<void>;
  editTransactionId: string | null;
  setEditTransactionId: (val: string | null) => void;
  subscriptions: Subscription[];
  addSubscription: (sub: Partial<Subscription>) => Promise<void>;
  updateSubscription: (id: string, patch: Partial<Subscription>) => Promise<void>;
  deleteSubscription: (id: string) => Promise<void>;
  fixedBills: Subscription[];
  addFixedBill: (sub: Partial<Subscription>) => Promise<void>;
  updateFixedBill: (id: string, patch: Partial<Subscription>) => Promise<void>;
  deleteFixedBill: (id: string) => Promise<void>;
  utilities: Subscription[];
  addUtility: (sub: Partial<Subscription>) => Promise<void>;
  updateUtility: (id: string, patch: Partial<Subscription>) => Promise<void>;
  deleteUtility: (id: string) => Promise<void>;
  goals: Goal[];
  addGoal: (goal: Partial<Goal>) => Promise<void>;
  updateGoal: (id: string, goal: Partial<Goal>) => Promise<void>;
  deleteGoal: (id: string) => Promise<void>;
  accounts: string[];
  accountObjects: Account[];
  setAccounts: (val: string[]) => void;
  reorderAccounts: (val: string[]) => Promise<void>;
  addAccount: (
    acc: string,
    currencyCode?: string,
    kind?: AccountKind,
    openingBalance?: number,
    creditLimit?: number | null,
    statementDay?: number | null,
    dueDay?: number | null
  ) => void;
  addCreditCardAccount: (params: {
    name: string;
    currencyCode?: string;
    creditLimit?: number | null;
    openingBalance?: number;
    issuer?: string;
    cardLastFour?: string;
    statementDay: number;
    gracePeriodDays?: number;
    dueDay?: number | null;
    apr?: number | null;
    cardColor?: string | null;
    reminderDaysBefore?: number;
  }) => Promise<void>;
  updateAccount: (nameOrId: string, patch: Partial<Account>) => Promise<{ success: boolean; error?: string }>;
  updateCreditCardDetails: (accountId: string, patch: Partial<CreditCardDetails>) => Promise<void>;
  renameAccount: (old: string, next: string) => void;
  deleteAccount: (
    acc: string,
    options?: { dependencyCheck?: () => { canDelete: boolean; reason?: string } }
  ) => Promise<{ success: boolean; error?: string }>;
  toggleArchiveAccount: (name: string) => void;
  accentColor: string;
  setAccentColor: (val: string) => void;
  authLoading: boolean;
  includeSavings: boolean;
  toggleIncludeSavings: (val: boolean) => void;
  session: Session | null;
  confirmAction: (title: string, message: string, onConfirm: () => void) => void;
  enableFoodBudget: boolean;
  toggleFoodBudget: (val: boolean) => void;
  enableSalaryPlanner: boolean;
  toggleSalaryPlanner: (val: boolean) => void;
  foodDailyLimit: number;
  setFoodDailyLimit: (val: number) => void;
  foodMonthlyLimit: number;
  setFoodMonthlyLimit: (val: number) => void;
  plannerItems: PlannerItem[];
  addPlannerItem: (item: Partial<PlannerItem>) => Promise<void>;
  deletePlannerItem: (id: string) => Promise<void>;
  isPinEnabled: boolean;
  togglePin: (val: boolean) => void;
  isBiometricEnabled: boolean;
  toggleBiometric: (val: boolean) => void;
  assets: Asset[];
  addAsset: (asset: Partial<Asset>) => Promise<void>;
  updateAsset: (id: string, patch: Partial<Asset>) => Promise<void>;
  deleteAsset: (id: string) => Promise<void>;
  isVaultEnabled: boolean;
  toggleVault: (val: boolean) => void;
  isClaimsEnabled: boolean;
  toggleClaims: (val: boolean) => void;
  isSharedPoolsEnabled: boolean;
  toggleSharedPools: (val: boolean) => void;
  activeAssetId: string | null;
  setActiveAssetId: (id: string | null) => void;
  showTransactionModal: boolean;
  setShowTransactionModal: (val: boolean) => void;
  isOffline: boolean;
  isSyncing: boolean;
  isGodMode: boolean;
  whaleAlert: boolean;
  sharkUndo: boolean;
  derryActive: boolean;
  penguinAlert: boolean;
  dragonAlert: boolean;
  phoenixAlert: boolean;
  triggerDerry: () => void;
  enableTimeBasedGreeting: boolean;
  toggleTimeBasedGreeting: (val: boolean) => Promise<void>;
  enableFridayThe13th: boolean;
  toggleFridayThe13th: (val: boolean) => Promise<void>;
  pinnedAccounts: string[];
  togglePinAccount: (name: string) => Promise<void>;
  pinnedCategories: string[];
  togglePinCategory: (name: string) => Promise<void>;
  isLiquidGlassEnabled: boolean;
  toggleLiquidGlass: (val: boolean) => Promise<void>;
  showCreditCardPaymentModal: boolean;
  setShowCreditCardPaymentModal: (val: boolean) => void;
  activePaymentCardId: string | null;
  paymentPrefill: CreditCardPaymentPrefill | null;
  openCreditCardPayment: (cardIdOrPrefill?: string | CreditCardPaymentPrefill) => void;
  closeCreditCardPayment: () => void;
  statements: CreditCardStatement[];
  creditCardPayments: CreditCardPayment[];
  creditCardAllocations: CreditCardPaymentAllocation[];
  addCreditCardStatement: (params: {
    accountId: string;
    statementDate: string;
    dueDate: string;
    openingBalance?: number;
    closingBalance: number;
    minimumPayment?: number;
    note?: string;
  }) => Promise<{ success: boolean; statement?: CreditCardStatement; error?: string }>;
  recordCreditCardPayment: (params: {
    accountId: string;
    sourceAccountId: string;
    statementId?: string | null;
    paymentDate: string;
    amount: number;
    paymentType: CreditCardPaymentType;
    note?: string;
    operationId?: string;
  }) => Promise<{ success: boolean; paymentId?: string; status?: "synced" | "pending_sync"; error?: string; alreadyProcessed?: boolean }>;
  rewardsConfigs: Record<string, CardRewardsConfig>;
  cashbackRecords: CashbackRecord[];
  saveRewardsConfig: (config: CardRewardsConfig) => Promise<void>;
  recordConfirmedCashback: (params: {
    card: Account;
    destinationAccount: Account;
    creditDestination: CashbackDestination;
    amount: number;
    date: string;
    note?: string;
    operationId?: string;
  }) => Promise<{ success: boolean; error?: string; record?: CashbackRecord }>;
  sharedPools: SharedPool[];
  sharedPoolMembers: SharedPoolMember[];
  sharedPoolCycles: SharedPoolCycle[];
  createSharedPool: (params: {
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
  }) => Promise<{ success: boolean; pool?: SharedPool; error?: string }>;
  recordPoolMemberPayment: (params: {
    poolId: string;
    memberId: string;
    amount: number;
    paymentDate?: string;
    note?: string;
    operationId?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  recordPoolSelfPrefund: (params: {
    poolId: string;
    sourceAccountId: string;
    amount: number;
    paymentDate?: string;
    note?: string;
    operationId?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  logSharedPoolCycle: (params: {
    poolId: string;
    billingDate?: string;
    overrideCost?: number | null;
    note?: string;
    operationId?: string;
  }) => Promise<{ success: boolean; cycle?: SharedPoolCycle; error?: string }>;
  undoLastSharedPoolCycle: (poolId: string) => Promise<{ success: boolean; error?: string }>;
  updateSharedPoolCost: (params: {
    poolId: string;
    newCycleCost: number;
    adjustMemberExpectations?: boolean;
  }) => Promise<{ success: boolean; error?: string }>;
  updateSharedPoolSettings: (params: {
    poolId: string;
    name?: string;
    category?: string;
    billingDay?: number;
    newCycleCost?: number;
    adjustMemberExpectations?: boolean;
  }) => Promise<{ success: boolean; error?: string }>;
  deleteSharedPool: (poolId: string, mode?: DeleteSharedPoolMode) => Promise<{ success: boolean; error?: string }>;
  refreshSharedPoolsData: () => Promise<void>;
  refreshAllData: () => Promise<void>;
};

/**
 * Volatile UI/status keys excluded from AppDataContext so data-heavy pages
 * (Dashboard, History, Analytics) do NOT re-render when toasts pop up/dismiss,
 * modals open/close, sync pills animate, or Easter-egg overlays trigger.
 */
type VolatileUIKeys =
  | "toast"
  | "editTransactionId"
  | "activeAssetId"
  | "showTransactionModal"
  | "showCreditCardPaymentModal"
  | "activePaymentCardId"
  | "paymentPrefill"
  | "isOffline"
  | "isSyncing"
  | "whaleAlert"
  | "sharkUndo"
  | "penguinAlert"
  | "dragonAlert"
  | "phoenixAlert";

export type AppDataContextType = Omit<AppContextType, VolatileUIKeys>;

// ─── Domain Context Types ───────────────────────────────────────────────────
export type AuthPrefsContextType = Pick<
  AppContextType,
  | "session"
  | "authLoading"
  | "userName"
  | "setUserName"
  | "currency"
  | "setCurrency"
  | "formatCurrency"
  | "exchangeRates"
  | "accentColor"
  | "setAccentColor"
  | "includeSavings"
  | "toggleIncludeSavings"
  | "enableFoodBudget"
  | "toggleFoodBudget"
  | "enableSalaryPlanner"
  | "toggleSalaryPlanner"
  | "foodDailyLimit"
  | "setFoodDailyLimit"
  | "foodMonthlyLimit"
  | "setFoodMonthlyLimit"
  | "isPinEnabled"
  | "togglePin"
  | "isBiometricEnabled"
  | "toggleBiometric"
  | "isVaultEnabled"
  | "toggleVault"
  | "isClaimsEnabled"
  | "toggleClaims"
  | "isSharedPoolsEnabled"
  | "toggleSharedPools"
  | "enableTimeBasedGreeting"
  | "toggleTimeBasedGreeting"
  | "enableFridayThe13th"
  | "toggleFridayThe13th"
  | "pinnedAccounts"
  | "togglePinAccount"
  | "pinnedCategories"
  | "togglePinCategory"
  | "isLiquidGlassEnabled"
  | "toggleLiquidGlass"
  | "isGodMode"
  | "derryActive"
  | "triggerDerry"
>;

export type UIActionsContextType = Pick<
  AppContextType,
  | "triggerToast"
  | "confirmAction"
  | "setEditTransactionId"
  | "setActiveAssetId"
  | "setShowTransactionModal"
  | "setShowCreditCardPaymentModal"
  | "openCreditCardPayment"
  | "closeCreditCardPayment"
> & {
  closeConfirm: () => void;
};

export type UIStatusContextType = Pick<
  AppContextType,
  | "toast"
  | "editTransactionId"
  | "activeAssetId"
  | "showTransactionModal"
  | "showCreditCardPaymentModal"
  | "activePaymentCardId"
  | "paymentPrefill"
  | "whaleAlert"
  | "sharkUndo"
  | "penguinAlert"
  | "dragonAlert"
  | "phoenixAlert"
> & {
  confirmState: ConfirmState;
};

export type SyncStatusContextType = Pick<
  AppContextType,
  "isOffline" | "isSyncing" | "refreshAllData"
>;

export type AccountsContextType = Pick<
  AppContextType,
  | "accounts"
  | "accountObjects"
  | "setAccounts"
  | "reorderAccounts"
  | "addAccount"
  | "addCreditCardAccount"
  | "updateAccount"
  | "updateCreditCardDetails"
  | "renameAccount"
  | "deleteAccount"
  | "toggleArchiveAccount"
  | "categories"
  | "setCategories"
  | "addCategory"
  | "deleteCategory"
>;

export type LedgerContextType = Pick<
  AppContextType,
  | "transactions"
  | "addTransaction"
  | "updateTransaction"
  | "deleteTransaction"
  | "subscriptions"
  | "addSubscription"
  | "updateSubscription"
  | "deleteSubscription"
  | "fixedBills"
  | "addFixedBill"
  | "updateFixedBill"
  | "deleteFixedBill"
  | "utilities"
  | "addUtility"
  | "updateUtility"
  | "deleteUtility"
>;

export type PlanningVaultContextType = Pick<
  AppContextType,
  | "goals"
  | "addGoal"
  | "updateGoal"
  | "deleteGoal"
  | "plannerItems"
  | "addPlannerItem"
  | "deletePlannerItem"
  | "assets"
  | "addAsset"
  | "updateAsset"
  | "deleteAsset"
>;

export type CreditCardsContextType = Pick<
  AppContextType,
  | "statements"
  | "creditCardPayments"
  | "creditCardAllocations"
  | "addCreditCardStatement"
  | "recordCreditCardPayment"
  | "rewardsConfigs"
  | "cashbackRecords"
  | "saveRewardsConfig"
  | "recordConfirmedCashback"
>;

export type SharedPoolsContextType = Pick<
  AppContextType,
  | "sharedPools"
  | "sharedPoolMembers"
  | "sharedPoolCycles"
  | "createSharedPool"
  | "recordPoolMemberPayment"
  | "recordPoolSelfPrefund"
  | "logSharedPoolCycle"
  | "undoLastSharedPoolCycle"
  | "updateSharedPoolCost"
  | "updateSharedPoolSettings"
  | "deleteSharedPool"
  | "refreshSharedPoolsData"
>;

export const AuthPrefsContext = createContext<AuthPrefsContextType | null>(null);
export const UIActionsContext = createContext<UIActionsContextType | null>(null);
export const UIStatusContext = createContext<UIStatusContextType | null>(null);
export const SyncStatusContext = createContext<SyncStatusContextType | null>(null);
export const AccountsContext = createContext<AccountsContextType | null>(null);
export const LedgerContext = createContext<LedgerContextType | null>(null);
export const PlanningVaultContext = createContext<PlanningVaultContextType | null>(null);
export const CreditCardsContext = createContext<CreditCardsContextType | null>(null);
export const SharedPoolsContext = createContext<SharedPoolsContextType | null>(null);

export const AppContext = createContext<AppContextType | null>(null);
export const AppDataContext = createContext<AppDataContextType | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isHydrating, setIsHydrating] = useState(true);

  // ─── User preferences + feature flags (persisted to user_metadata) ──────
  const prefs = useUserPreferences(session);
  const {
    userName, setUserName,
    currency, setCurrency,
    accentColor, setAccentColor,
    includeSavings, toggleIncludeSavings,
    enableFoodBudget, toggleFoodBudget,
    enableSalaryPlanner, toggleSalaryPlanner,
    foodDailyLimit, setFoodDailyLimit,
    foodMonthlyLimit, setFoodMonthlyLimit,
    isPinEnabled, togglePin,
    isBiometricEnabled, toggleBiometric,
    isVaultEnabled, toggleVault,
    isClaimsEnabled, toggleClaims,
    isSharedPoolsEnabled, toggleSharedPools,
    enableTimeBasedGreeting, toggleTimeBasedGreeting,
    enableFridayThe13th, toggleFridayThe13th,
    pinnedAccounts, togglePinAccount,
    pinnedCategories, togglePinCategory,
    isLiquidGlassEnabled, toggleLiquidGlass,
  } = prefs;

  // ─── Remaining non-preference state ─────────────────────────────────────
  const [exchangeRates, setExchangeRates] = useState<Record<string, number>>({});

  // ─── Accounts + Categories (extracted to hooks/useAccountsState) ────────
  const {
    accountObjects,
    setAccountObjects,
    accounts,
    setAccounts,
    addAccount,
    addCreditCardAccount,
    updateAccount,
    updateCreditCardDetails,
    renameAccount,
    deleteAccount,
    toggleArchiveAccount,
    reorderAccounts,
    resetAccountsState,
    categories,
    setCategoriesRaw,
    setCategories,
    addCategory,
    deleteCategory,
    categoriesRef,
  } = useAccountsState(session);

  // ─── Remaining app-level state moved to dedicated CRUD hooks below ──────

  // ─── Easter Eggs (UI state extracted to hooks/useEasterEggsUI) ──────────
  const {
    isGodMode,
    whaleAlert,
    sharkUndo,
    derryActive,
    penguinAlert,
    dragonAlert,
    phoenixAlert,
    triggerWhaleAlert,
    maybeTriggerPenguinAlert,
    triggerDragonAlert,
    triggerPhoenixAlert,
    triggerDerry,
    showSharkUndo,
    deletedItemCacheRef,
    cacheDeletedItem,
    clearCacheTimeout,
  } = useEasterEggsUI();

  // Shark-undo restore — lives here because it needs access to the CRUD
  // setters from multiple domains (transactions, goals, trade items, assets).
  //
  // Wrapped in useCallback (and mirrored into a ref below) so the mount-once
  // shake-listener always invokes the LATEST closure rather than the one
  // captured on first render. Today every dep this closes over happens to be
  // stable, so it works either way — but pinning the contract here means a
  // future refactor that adds, say, a state-derived dep won't silently break
  // shake-to-undo by restoring stale data.
  const triggerSharkUndo = useCallback(async () => {
    const cached = deletedItemCacheRef.current;
    if (!cached) return;
    clearCacheTimeout();
    showSharkUndo();

    try {
      const { type, item } = cached;
      if (type === "transaction") {
        const res = await restoreDeletedTransactionRef.current(item as Transaction);
        if (!res.success) {
          triggerToast(`❌ Undo failed: ${res.error || "Please try again."}`);
          return;
        }
      } else if (type === "goal") {
        const g = item as Goal;
        const payload = { title: g.title, current_amount: g.current || 0, target_amount: g.target, is_pinned: g.isPinned || false, user_id: g.user_id };
        const { data, error } = await supabase.from("goals").insert(payload).select().single();
        if (error || !data) {
          triggerToast(`❌ Undo failed: ${error?.message || "Could not restore goal."}`);
          return;
        }
        setGoals(prev => [{ ...g, id: data.id } as Goal, ...prev]);
      } else if (type === "asset") {
        const { id: _id, ...rest } = item as Asset;
        void _id;
        const { data, error } = await supabase.from("asset_vault").insert(rest).select().single();
        if (error || !data) {
          triggerToast(`❌ Undo failed: ${error?.message || "Could not restore asset."}`);
          return;
        }
        setAssets(prev => [data as Asset, ...prev]);
      }
      triggerToast("🦈 Undo successful!");
      triggerPhoenixAlert();
    } catch {
      triggerToast("❌ Undo failed.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    deletedItemCacheRef,
    clearCacheTimeout,
    showSharkUndo,
    triggerPhoenixAlert,
  ]);

  // Ref mirror so the mount-once accelerometer listener can call the current
  // version of triggerSharkUndo without rebinding on every callback identity
  // change (which would tear down + reinstall the native motion subscription
  // every render — wasteful and battery-unfriendly).
  const triggerSharkUndoRef = React.useRef(triggerSharkUndo);
  useEffect(() => {
    triggerSharkUndoRef.current = triggerSharkUndo;
  }, [triggerSharkUndo]);

  // Shake-to-Undo: Listen for device acceleration
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    try {
      import('@capacitor/motion').then(({ Motion }) => {
        let lastShake = 0;
        type AccelEvent = { x?: number; y?: number; z?: number; acceleration?: { x: number; y: number; z: number } };
        const listener = Motion.addListener('accel', (event: AccelEvent) => {
          const src = event.acceleration || event;
          const x = src.x ?? 0;
          const y = src.y ?? 0;
          const z = src.z ?? 0;
          const magnitude = Math.sqrt(x * x + y * y + z * z);
          if (magnitude > 25 && Date.now() - lastShake > 2000) {
            lastShake = Date.now();
            // Read through the ref so we always invoke the freshest closure
            // even though the listener itself is bound exactly once.
            if (deletedItemCacheRef.current) triggerSharkUndoRef.current();
          }
        });
        cleanup = () => { listener.then((l: { remove?: () => void }) => l.remove?.()).catch(() => { }); };
      }).catch(() => { });
    } catch { }
    return () => { if (cleanup) cleanup(); };
    // Mount-once: the listener reads `triggerSharkUndoRef.current` on every
    // shake, so we never need to re-subscribe. `deletedItemCacheRef` is a
    // stable ref by contract.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Capgo OTA Safe Boot Trigger
  // Removed: app ships as a full APK per release, no over-the-air updates,
  // so there is no pending bundle to "confirm ready" to the updater plugin.

  // ─── UI State (toast, confirm modal, modal flags) ───────────────────────
  const {
    toast,
    triggerToast,
    confirmState,
    confirmAction,
    closeConfirm,
    editTransactionId,
    setEditTransactionId,
    activeAssetId,
    setActiveAssetId,
    showTransactionModal,
    setShowTransactionModal,
  } = useUIState();

  // Forward-declared ref for `isOffline` initialized synchronously from
  // navigator.onLine so offline launches don't fire failing cloud queries.
  const isOfflineRef = React.useRef(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );

  // Shared optimistic mutation tracker so in-flight refreshData() never
  // clobbers local adds, edits, deletes, restores, repayments, or cashback.
  const localTxTracker = useMemo(() => createLocalTxTracker(), []);

  // Forward-declared refs to flush offline statements & refresh secondary modules on sync/reconnect
  const refreshPaymentsDataRef = React.useRef<(() => Promise<void>) | null>(null);
  const refreshSharedPoolsDataRef = React.useRef<(() => Promise<void>) | null>(null);
  const reloadCashbackDataRef = React.useRef<(() => Promise<void>) | null>(null);
  const isSharedPoolsEnabledRef = React.useRef(isSharedPoolsEnabled);
  useEffect(() => {
    isSharedPoolsEnabledRef.current = isSharedPoolsEnabled;
  }, [isSharedPoolsEnabled]);

  // ─── Planning state (goals + plannerItems + their CRUD) ─────────────────
  const {
    goals,
    setGoals,
    plannerItems,
    setPlannerItems,
    addGoal,
    updateGoal,
    deleteGoal,
    addPlannerItem,
    deletePlannerItem,
  } = usePlanningState({ session, cacheDeletedItem, triggerDragonAlert, triggerToast });

  // ─── Modules data (assets + asset CRUD) ─────────────────────────────────
  const {
    assets,
    setAssets,
    addAsset,
    updateAsset,
    deleteAsset,
  } = useModulesData({ session, cacheDeletedItem, triggerToast });

  // ─── Money state (transactions, subscriptions, utilities + their CRUD) ──
  const {
    transactions,
    setTransactions,
    subscriptions,
    setSubscriptions,
    fixedBills,
    setFixedBills,
    utilities,
    setUtilities,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    restoreDeletedTransaction,
    addSubscription,
    updateSubscription,
    deleteSubscription,
    addFixedBill,
    updateFixedBill,
    deleteFixedBill,
    addUtility,
    updateUtility,
    deleteUtility,
  } = useMoneyState({
    session,
    isOfflineRef,
    localTxTracker,
    triggerToast,
    triggerWhaleAlert,
    maybeTriggerPenguinAlert,
    cacheDeletedItem,
  });

  const restoreDeletedTransactionRef = React.useRef(restoreDeletedTransaction);
  useEffect(() => {
    restoreDeletedTransactionRef.current = restoreDeletedTransaction;
  }, [restoreDeletedTransaction]);

  // ─── Sync layer (hydrateFromCache, refreshData, offline queue, network) ─
  const {
    isOffline,
    isSyncing,
    hydrateFromCache,
    refreshData,
    syncOfflineQueue: _syncOfflineQueue,
  } = useSyncState(session, {
    setTransactions,
    setGoals,
    setSubscriptions,
    setFixedBills,
    setUtilities,
    setPlannerItems,
    setAssets,
    setAccountObjects,
    setCategoriesRaw,
    setCategories,
    triggerToast,
    categoriesRef,
    localTxTracker,
    onOnlineReconnect: () => {
      void refreshPaymentsDataRef.current?.();
      if (isSharedPoolsEnabledRef.current) {
        void refreshSharedPoolsDataRef.current?.();
      }
      void reloadCashbackDataRef.current?.();
    },
    onRefreshSecondary: async () => {
      await Promise.allSettled([
        refreshPaymentsDataRef.current?.(),
        isSharedPoolsEnabledRef.current ? refreshSharedPoolsDataRef.current?.() : Promise.resolve(),
        reloadCashbackDataRef.current?.(),
      ]);
    },
  });
  void _syncOfflineQueue;

  const refreshAllData = useCallback(async () => {
    if (session?.user) {
      await refreshData(session.user);
    }
  }, [session?.user, refreshData]);

  // Keep isOfflineRef synced with the live isOffline state for lazy reads
  // inside useMoneyState callbacks.
  useEffect(() => {
    isOfflineRef.current = isOffline;
  }, [isOffline]);

  // ─── Credit Card Payments & Statements (Phase 2D) ──────────────────────
  const {
    statements,
    payments: creditCardPayments,
    allocations: creditCardAllocations,
    addCreditCardStatement,
    recordCreditCardPayment,
    refreshPaymentsData,
  } = useCreditCardPayments({
    session,
    isOfflineRef,
    localTxTracker,
    accountObjects,
    transactions,
    addTransaction,
    setTransactions,
    triggerToast,
  });

  useEffect(() => {
    refreshPaymentsDataRef.current = refreshPaymentsData;
  }, [refreshPaymentsData]);

  const [showCreditCardPaymentModal, setShowCreditCardPaymentModal] = useState(false);
  const [activePaymentCardId, setActivePaymentCardId] = useState<string | null>(null);
  const [paymentPrefill, setPaymentPrefill] = useState<CreditCardPaymentPrefill | null>(null);

  const openCreditCardPayment = useCallback((cardIdOrPrefill?: string | CreditCardPaymentPrefill) => {
    if (typeof cardIdOrPrefill === "string") {
      setActivePaymentCardId(cardIdOrPrefill);
      setPaymentPrefill(null);
    } else if (cardIdOrPrefill && typeof cardIdOrPrefill === "object") {
      setActivePaymentCardId(cardIdOrPrefill.cardId);
      setPaymentPrefill(cardIdOrPrefill);
    } else {
      setPaymentPrefill(null);
    }
    setShowCreditCardPaymentModal(true);
  }, []);

  const closeCreditCardPayment = useCallback(() => {
    setShowCreditCardPaymentModal(false);
    setActivePaymentCardId(null);
    setPaymentPrefill(null);
  }, []);

  // ─── Credit Card Cashback & Rewards (Phase 3B) ──────────────────────────
  const {
    rewardsConfigs,
    cashbackRecords,
    saveRewardsConfig,
    recordConfirmedCashback,
    reloadCashbackData,
  } = useCashbackRewards({
    session,
    isOfflineRef,
    localTxTracker,
    accountObjects,
    addTransaction,
    setTransactions,
    triggerToast,
  });

  useEffect(() => {
    reloadCashbackDataRef.current = reloadCashbackData;
  }, [reloadCashbackData]);

  // ─── Prepaid Shared Subscription Pools ──────────────────────────────────
  const {
    sharedPools,
    sharedPoolMembers,
    sharedPoolCycles,
    createSharedPool,
    recordPoolMemberPayment,
    recordPoolSelfPrefund,
    logSharedPoolCycle,
    undoLastSharedPoolCycle,
    updateSharedPoolCost,
    updateSharedPoolSettings,
    deleteSharedPool,
    refreshSharedPoolsData,
  } = useSharedPools({
    session,
    enabled: isSharedPoolsEnabled,
    isOfflineRef,
    localTxTracker,
    accountObjects,
    setTransactions,
    triggerToast,
  });

  useEffect(() => {
    refreshSharedPoolsDataRef.current = refreshSharedPoolsData;
  }, [refreshSharedPoolsData]);

  // Currency formatter — integer math to avoid floating-point errors.
  const formatCurrency = useCallback(
    (amount: number, overrideCurrency?: string) => {
      const code = overrideCurrency || currency;
      const cents = Math.round((Number.isFinite(amount) ? amount : 0) * 100);
      const whole = Math.floor(Math.abs(cents) / 100);
      const remainder = Math.abs(cents) % 100;
      const sign = cents < 0 ? "-" : "";
      return `${code} ${sign}${whole.toLocaleString()}.${String(remainder).padStart(2, "0")}`;
    },
    [currency]
  );

  // Exchange rate fetch — cache-first, non-blocking, with 6-hour TTL so we
  // don't hit the remote API on every mount/relaunch while keeping rates fresh.
  useEffect(() => {
    const CACHE_KEY = "exchange_rates_cache_v2";
    const LEGACY_KEY = "exchange_rates_cache";
    const TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
    let cancelled = false;

    const loadAndMaybeRefreshRates = async () => {
      let cachedTimestamp = 0;

      // 1. Hydrate immediately from cached rates if available
      try {
        const cached = await localforage.getItem<{ rates: Record<string, number>; fetchedAt: number }>(CACHE_KEY);
        if (!cancelled && cached?.rates) {
          setExchangeRates(cached.rates);
          cachedTimestamp = cached.fetchedAt || 0;
        } else {
          const legacy = await localforage.getItem<Record<string, number>>(LEGACY_KEY);
          if (!cancelled && legacy) {
            setExchangeRates(legacy);
          }
        }
      } catch {
        /* ignore cache read failure */
      }

      // 2. Skip network fetch if cached rates are still fresh or device is offline
      if (Date.now() - cachedTimestamp < TTL_MS) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;

      // 3. Background refresh — never blocks startup or transaction entry
      try {
        const res = await fetch("https://open.er-api.com/v6/latest/MYR");
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data?.rates) {
          setExchangeRates(data.rates);
          try {
            await localforage.setItem(CACHE_KEY, {
              rates: data.rates,
              fetchedAt: Date.now(),
            });
          } catch { }
        }
      } catch {
        /* keep cached rates silently */
      }
    };

    void loadAndMaybeRefreshRates();
    return () => {
      cancelled = true;
    };
  }, []);

  // 🎃 Friday the 13th — auto-trigger the Derry horror sequence at 13:13
  // local time on any Friday the 13th, behind the `enableFridayThe13th` flag
  // in Profile so it's opt-in. Fires at most once per calendar day via a
  // localStorage guard.
  useEffect(() => {
    if (!enableFridayThe13th) return;
    if (typeof window === "undefined") return;
    const check = () => {
      const now = new Date();
      if (now.getDay() !== 5) return; // Friday only (0=Sun..5=Fri)
      if (now.getDate() !== 13) return;
      if (now.getHours() !== 13 || now.getMinutes() !== 13) return;
      const key = `derry_fired_${now.toISOString().slice(0, 10)}`;
      if (localStorage.getItem(key) === "true") return;
      localStorage.setItem(key, "true");
      triggerDerry();
    };
    // Check immediately on mount (covers opening the app AT 13:13), then
    // poll every 30s so we don't miss the minute boundary.
    check();
    const interval = setInterval(check, 30000);
    return () => clearInterval(interval);
  }, [enableFridayThe13th, triggerDerry]);

  // 🎮 Konami Code listener — ↑↑↓↓←→←→BA toggles god mode on desktop PWA
  // builds. Mobile users still have the 7-tap avatar gesture.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const SEQUENCE = [
      "ArrowUp", "ArrowUp",
      "ArrowDown", "ArrowDown",
      "ArrowLeft", "ArrowRight",
      "ArrowLeft", "ArrowRight",
      "b", "a",
    ];
    let idx = 0;
    const handler = (e: KeyboardEvent) => {
      const expected = SEQUENCE[idx];
      const pressed = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (pressed === expected) {
        idx += 1;
        if (idx === SEQUENCE.length) {
          idx = 0;
          const current = localStorage.getItem("god_mode") === "true";
          localStorage.setItem("god_mode", current ? "false" : "true");
          window.location.reload();
        }
      } else {
        // Allow partial restart: if the mismatched key IS the first in the
        // sequence, treat it as a fresh attempt.
        idx = pressed === SEQUENCE[0] ? 1 : 0;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    const initSession = async () => {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) {
          const msg = (error.message || "").toLowerCase();
          const isAuthRevoked =
            msg.includes("invalid refresh token") ||
            msg.includes("refresh token not found") ||
            msg.includes("jwt expired") ||
            error.status === 400 ||
            error.status === 401;
          const isNetwork =
            isOfflineRef.current ||
            error.name === "AuthRetryableFetchError" ||
            msg.includes("failed to fetch") ||
            msg.includes("network");
          if (isAuthRevoked && !isNetwork) {
            await supabase.auth.signOut().catch(() => { });
            setSession(null);
          } else {
            console.warn("[initSession] Non-fatal session check error (preserving local session):", error);
            if (session) setSession(session);
          }
        } else {
          setSession(session);
        }
      } catch (err) {
        console.warn("[initSession] Network/storage exception during session recovery:", err);
        if (!isOfflineRef.current) {
          const msg = err instanceof Error ? err.message.toLowerCase() : "";
          if (msg.includes("invalid refresh token") || msg.includes("refresh token not found")) {
            await supabase.auth.signOut().catch(() => { });
            setSession(null);
          }
        }
      } finally {
        setAuthLoading(false);
      }
    };
    initSession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  // refreshData, syncOfflineQueue, network listeners — all owned by useSyncState (above).

  // ─── Memoised public-facing slices ──────────────────────────────────────
  // Without these `.filter()`s would re-run on every provider render (and at
  // 10k+ tx every Easter-egg/toast/modal toggle would burn ~1ms + force every
  // downstream useMemo that depends on `transactions` to recompute because
  // the array reference would change). Memoising stabilises the references.
  const sessionUserId = session?.user?.id;
  const visibleTransactions = useMemo(
    () =>
      transactions.filter(
        (t) => (!t.user_id || t.user_id === sessionUserId) && !t.deleted_at
      ),
    [transactions, sessionUserId]
  );
  const visibleSubscriptions = useMemo(
    () => subscriptions.filter((s) => !s.user_id || s.user_id === sessionUserId),
    [subscriptions, sessionUserId]
  );
  const visibleFixedBills = useMemo(
    () => fixedBills.filter((f) => !f.user_id || f.user_id === sessionUserId),
    [fixedBills, sessionUserId]
  );
  const visibleUtilities = useMemo(
    () => utilities.filter((u) => !u.user_id || u.user_id === sessionUserId),
    [utilities, sessionUserId]
  );
  const visibleGoals = useMemo(
    () => goals.filter((g) => !g.user_id || g.user_id === sessionUserId),
    [goals, sessionUserId]
  );

  // Track the last user ID we hydrated/refreshed so TOKEN_REFRESHED or
  // USER_UPDATED events (e.g. toggling a preference) don't re-trigger a
  // full multi-table Supabase reload, while switching users always clears
  // stale state first to guarantee strict cross-user isolation.
  const lastHydratedUserIdRef = React.useRef<string | null>(null);

  useEffect(() => {
    // Wait until Supabase finishes restoring the initial session so we
    // don't flash logged-out state or drop isHydrating prematurely.
    if (authLoading) return;

    let cancelled = false;

    if (session?.user) {
      const userId = session.user.id;

      // Same user (e.g. TOKEN_REFRESHED or USER_UPDATED): skip re-hydrating
      // preferences/history so in-flight preference toggles and active UI state
      // are never overwritten by stale auth event snapshots.
      if (lastHydratedUserIdRef.current === userId) {
        setIsHydrating(false);
        return;
      }

      // First hydration for this user: sync metadata preferences
      prefs.hydrateFromMetadata(session.user.user_metadata, session.user.email, userId);

      // Switching from another user on the same device: wipe previous user's
      // in-memory state immediately before hydrating the new user.
      if (lastHydratedUserIdRef.current && lastHydratedUserIdRef.current !== userId) {
        localTxTracker.clear();
        resetAccountsState();
        setTransactions([]);
        setGoals([]);
        setSubscriptions([]);
        setFixedBills([]);
        setUtilities([]);
        setPlannerItems([]);
        setAssets([]);
      }

      lastHydratedUserIdRef.current = userId;

      const userSnapshot = session.user;
      hydrateFromCache(userSnapshot)
        .finally(() => {
          if (!cancelled) setIsHydrating(false);
        })
        .then(() => {
          if (!cancelled) {
            void refreshData(userSnapshot);
          }
        });
    } else {
      lastHydratedUserIdRef.current = null;
      localTxTracker.clear();
      prefs.resetPreferences();
      resetAccountsState();
      setTransactions([]);
      setGoals([]);
      setSubscriptions([]);
      setFixedBills([]);
      setUtilities([]);
      setPlannerItems([]);
      setAssets([]);
      setIsHydrating(false);
    }

    return () => {
      cancelled = true;
    };
    // Fires on auth readiness and session changes. Child setters and sync
    // callbacks are stable by contract.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, session]);

  // --- Supabase CRUD (transactions/subs/utilities owned by useMoneyState;
  //     goals/planner owned by usePlanningState; assets/trades owned by
  //     useModulesData — see provider hook calls above) ---

  // ─── Domain-Scoped Memoised Context Values ──────────────────────────────
  const authPrefsValue = useMemo<AuthPrefsContextType>(
    () => ({
      session,
      authLoading,
      userName, setUserName,
      currency, setCurrency, formatCurrency, exchangeRates,
      accentColor, setAccentColor,
      includeSavings, toggleIncludeSavings,
      enableFoodBudget, toggleFoodBudget,
      enableSalaryPlanner, toggleSalaryPlanner,
      foodDailyLimit, setFoodDailyLimit,
      foodMonthlyLimit, setFoodMonthlyLimit,
      isPinEnabled, togglePin,
      isBiometricEnabled, toggleBiometric,
      isVaultEnabled, toggleVault,
      isClaimsEnabled, toggleClaims,
      isSharedPoolsEnabled, toggleSharedPools,
      enableTimeBasedGreeting, toggleTimeBasedGreeting,
      enableFridayThe13th, toggleFridayThe13th,
      pinnedAccounts, togglePinAccount,
      pinnedCategories, togglePinCategory,
      isLiquidGlassEnabled, toggleLiquidGlass,
      isGodMode, derryActive, triggerDerry,
    }),
    [
      session, authLoading,
      userName, setUserName,
      currency, setCurrency, formatCurrency, exchangeRates,
      accentColor, setAccentColor,
      includeSavings, toggleIncludeSavings,
      enableFoodBudget, toggleFoodBudget,
      enableSalaryPlanner, toggleSalaryPlanner,
      foodDailyLimit, setFoodDailyLimit,
      foodMonthlyLimit, setFoodMonthlyLimit,
      isPinEnabled, togglePin,
      isBiometricEnabled, toggleBiometric,
      isVaultEnabled, toggleVault,
      isClaimsEnabled, toggleClaims,
      isSharedPoolsEnabled, toggleSharedPools,
      enableTimeBasedGreeting, toggleTimeBasedGreeting,
      enableFridayThe13th, toggleFridayThe13th,
      pinnedAccounts, togglePinAccount,
      pinnedCategories, togglePinCategory,
      isLiquidGlassEnabled, toggleLiquidGlass,
      isGodMode, derryActive, triggerDerry,
    ]
  );

  const uiActionsValue = useMemo<UIActionsContextType>(
    () => ({
      triggerToast,
      confirmAction,
      closeConfirm,
      setEditTransactionId,
      setActiveAssetId,
      setShowTransactionModal,
      setShowCreditCardPaymentModal,
      openCreditCardPayment,
      closeCreditCardPayment,
    }),
    [
      triggerToast,
      confirmAction,
      closeConfirm,
      setEditTransactionId,
      setActiveAssetId,
      setShowTransactionModal,
      setShowCreditCardPaymentModal,
      openCreditCardPayment,
      closeCreditCardPayment,
    ]
  );

  const uiStatusValue = useMemo<UIStatusContextType>(
    () => ({
      toast,
      confirmState,
      editTransactionId,
      activeAssetId,
      showTransactionModal,
      showCreditCardPaymentModal,
      activePaymentCardId,
      paymentPrefill,
      whaleAlert,
      sharkUndo,
      penguinAlert,
      dragonAlert,
      phoenixAlert,
    }),
    [
      toast,
      confirmState,
      editTransactionId,
      activeAssetId,
      showTransactionModal,
      showCreditCardPaymentModal,
      activePaymentCardId,
      paymentPrefill,
      whaleAlert,
      sharkUndo,
      penguinAlert,
      dragonAlert,
      phoenixAlert,
    ]
  );

  const syncStatusValue = useMemo<SyncStatusContextType>(
    () => ({ isOffline, isSyncing, refreshAllData }),
    [isOffline, isSyncing, refreshAllData]
  );

  const accountsValue = useMemo<AccountsContextType>(
    () => ({
      accounts,
      accountObjects,
      setAccounts,
      reorderAccounts,
      addAccount,
      addCreditCardAccount,
      updateAccount,
      updateCreditCardDetails,
      renameAccount,
      deleteAccount,
      toggleArchiveAccount,
      categories,
      setCategories,
      addCategory,
      deleteCategory,
    }),
    [
      accounts,
      accountObjects,
      setAccounts,
      reorderAccounts,
      addAccount,
      addCreditCardAccount,
      updateAccount,
      updateCreditCardDetails,
      renameAccount,
      deleteAccount,
      toggleArchiveAccount,
      categories,
      setCategories,
      addCategory,
      deleteCategory,
    ]
  );

  const ledgerValue = useMemo<LedgerContextType>(
    () => ({
      transactions: visibleTransactions,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      subscriptions: visibleSubscriptions,
      addSubscription,
      updateSubscription,
      deleteSubscription,
      fixedBills: visibleFixedBills,
      addFixedBill,
      updateFixedBill,
      deleteFixedBill,
      utilities: visibleUtilities,
      addUtility,
      updateUtility,
      deleteUtility,
    }),
    [
      visibleTransactions,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      visibleSubscriptions,
      addSubscription,
      updateSubscription,
      deleteSubscription,
      visibleFixedBills,
      addFixedBill,
      updateFixedBill,
      deleteFixedBill,
      visibleUtilities,
      addUtility,
      updateUtility,
      deleteUtility,
    ]
  );

  const planningVaultValue = useMemo<PlanningVaultContextType>(
    () => ({
      goals: visibleGoals,
      addGoal,
      updateGoal,
      deleteGoal,
      plannerItems,
      addPlannerItem,
      deletePlannerItem,
      assets,
      addAsset,
      updateAsset,
      deleteAsset,
    }),
    [
      visibleGoals,
      addGoal,
      updateGoal,
      deleteGoal,
      plannerItems,
      addPlannerItem,
      deletePlannerItem,
      assets,
      addAsset,
      updateAsset,
      deleteAsset,
    ]
  );

  const creditCardsValue = useMemo<CreditCardsContextType>(
    () => ({
      statements,
      creditCardPayments,
      creditCardAllocations,
      addCreditCardStatement,
      recordCreditCardPayment,
      rewardsConfigs,
      cashbackRecords,
      saveRewardsConfig,
      recordConfirmedCashback,
    }),
    [
      statements,
      creditCardPayments,
      creditCardAllocations,
      addCreditCardStatement,
      recordCreditCardPayment,
      rewardsConfigs,
      cashbackRecords,
      saveRewardsConfig,
      recordConfirmedCashback,
    ]
  );

  const sharedPoolsValue = useMemo<SharedPoolsContextType>(
    () => ({
      sharedPools,
      sharedPoolMembers,
      sharedPoolCycles,
      createSharedPool,
      recordPoolMemberPayment,
      recordPoolSelfPrefund,
      logSharedPoolCycle,
      undoLastSharedPoolCycle,
      updateSharedPoolCost,
      updateSharedPoolSettings,
      deleteSharedPool,
      refreshSharedPoolsData,
    }),
    [
      sharedPools,
      sharedPoolMembers,
      sharedPoolCycles,
      createSharedPool,
      recordPoolMemberPayment,
      recordPoolSelfPrefund,
      logSharedPoolCycle,
      undoLastSharedPoolCycle,
      updateSharedPoolCost,
      updateSharedPoolSettings,
      deleteSharedPool,
      refreshSharedPoolsData,
    ]
  );

  // Backward-compatible facade combining all non-volatile domain values.
  const dataContextValue = useMemo<AppDataContextType>(
    () => ({
      ...authPrefsValue,
      ...uiActionsValue,
      ...accountsValue,
      ...ledgerValue,
      ...planningVaultValue,
      ...creditCardsValue,
      ...sharedPoolsValue,
      refreshAllData,
    }),
    [
      authPrefsValue,
      uiActionsValue,
      accountsValue,
      ledgerValue,
      planningVaultValue,
      creditCardsValue,
      sharedPoolsValue,
      refreshAllData,
    ]
  );

  // Full backward-compatible context value (includes volatile UI & sync flags).
  const contextValue = useMemo<AppContextType>(
    () => ({
      ...dataContextValue,
      toast,
      editTransactionId,
      activeAssetId,
      showTransactionModal,
      showCreditCardPaymentModal,
      activePaymentCardId,
      paymentPrefill,
      isOffline,
      isSyncing,
      whaleAlert,
      sharkUndo,
      penguinAlert,
      dragonAlert,
      phoenixAlert,
    }),
    [
      dataContextValue,
      toast,
      editTransactionId,
      activeAssetId,
      showTransactionModal,
      showCreditCardPaymentModal,
      activePaymentCardId,
      paymentPrefill,
      isOffline,
      isSyncing,
      whaleAlert,
      sharkUndo,
      penguinAlert,
      dragonAlert,
      phoenixAlert,
    ]
  );

  if (isHydrating || authLoading) {
    return (
      <div className="fixed inset-0 z-[999] flex flex-col items-center justify-center bg-background">
        <p className="text-muted-foreground animate-pulse font-medium text-sm">Loading Tracker...</p>
      </div>
    );
  }

  return (
    <AuthPrefsContext.Provider value={authPrefsValue}>
      <UIActionsContext.Provider value={uiActionsValue}>
        <UIStatusContext.Provider value={uiStatusValue}>
          <SyncStatusContext.Provider value={syncStatusValue}>
            <AccountsContext.Provider value={accountsValue}>
              <LedgerContext.Provider value={ledgerValue}>
                <PlanningVaultContext.Provider value={planningVaultValue}>
                  <CreditCardsContext.Provider value={creditCardsValue}>
                    <SharedPoolsContext.Provider value={sharedPoolsValue}>
                      <AppDataContext.Provider value={dataContextValue}>
                        <AppContext.Provider value={contextValue}>
                          {children}
                          <EasterEggOverlays />
                          <GlobalConfirmDialog />
                        </AppContext.Provider>
                      </AppDataContext.Provider>
                    </SharedPoolsContext.Provider>
                  </CreditCardsContext.Provider>
                </PlanningVaultContext.Provider>
              </LedgerContext.Provider>
            </AccountsContext.Provider>
          </SyncStatusContext.Provider>
        </UIStatusContext.Provider>
      </UIActionsContext.Provider>
    </AuthPrefsContext.Provider>
  );
}

export function useAuthPrefs() {
  const ctx = useContext(AuthPrefsContext);
  if (!ctx) throw new Error("useAuthPrefs must be used within an AppProvider");
  return ctx;
}

export function useUIActions() {
  const ctx = useContext(UIActionsContext);
  if (!ctx) throw new Error("useUIActions must be used within an AppProvider");
  return ctx;
}

export function useUIStatus() {
  const ctx = useContext(UIStatusContext);
  if (!ctx) throw new Error("useUIStatus must be used within an AppProvider");
  return ctx;
}

export function useSyncStatus() {
  const ctx = useContext(SyncStatusContext);
  if (!ctx) throw new Error("useSyncStatus must be used within an AppProvider");
  return ctx;
}

export function useAccounts() {
  const ctx = useContext(AccountsContext);
  if (!ctx) throw new Error("useAccounts must be used within an AppProvider");
  return ctx;
}

export function useLedger() {
  const ctx = useContext(LedgerContext);
  if (!ctx) throw new Error("useLedger must be used within an AppProvider");
  return ctx;
}

export function usePlanningVault() {
  const ctx = useContext(PlanningVaultContext);
  if (!ctx) throw new Error("usePlanningVault must be used within an AppProvider");
  return ctx;
}

export function useCreditCards() {
  const ctx = useContext(CreditCardsContext);
  if (!ctx) throw new Error("useCreditCards must be used within an AppProvider");
  return ctx;
}

export function useSharedPoolsContext() {
  const ctx = useContext(SharedPoolsContext);
  if (!ctx) throw new Error("useSharedPoolsContext must be used within an AppProvider");
  return ctx;
}

export function useAppContext() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useAppContext must be used within an AppProvider");
  return ctx;
}

export function useAppData() {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error("useAppData must be used within an AppProvider");
  return ctx;
}