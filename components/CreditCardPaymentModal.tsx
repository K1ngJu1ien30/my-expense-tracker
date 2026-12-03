"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { motion, AnimatePresence, PanInfo, useDragControls } from "framer-motion";
import {
  X,
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ArrowRight,
  PlusCircle,
  FileText,
  Info,
  Check,
} from "lucide-react";
import { useAccounts, useAuthPrefs, useCreditCards, useLedger, useSharedPoolsContext, useUIActions } from "@/lib/context";
import { NativeHaptics } from "@/lib/haptics";
import { useBackButtonDismiss } from "@/lib/modalBackStack";
import { BACKDROP_TRANSITION, IOS_EASE, SHEET_VARIANTS } from "@/lib/motion";
import { cn, dateKeyToUtcMs, formatLocalDate } from "@/lib/utils";
import CustomDatePicker from "@/components/CustomDatePicker";
import {
  calculateStatementRemaining,
  calculateMinimumRemaining,
} from "@/lib/hooks/useCreditCardPayments";
import { calculateAccountBalances } from "@/lib/balance";
import { computeAccountPoolReserves } from "@/lib/sharedPools";
import type { CreditCardPaymentPrefill, CreditCardPaymentType } from "@/lib/types";

export default function CreditCardPaymentModal({
  isOpen,
  onClose,
  initialCardId,
  initialPrefill,
  isOffline = false,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialCardId?: string | null;
  initialPrefill?: CreditCardPaymentPrefill | null;
  isOffline?: boolean;
}) {
  const { accountObjects } = useAccounts();
  const { transactions } = useLedger();
  const { sharedPools } = useSharedPoolsContext();
  const { currency, accentColor } = useAuthPrefs();
  const { triggerToast } = useUIActions();
  const {
    statements,
    creditCardPayments,
    creditCardAllocations,
    addCreditCardStatement,
    recordCreditCardPayment,
  } = useCreditCards();
  const dragControls = useDragControls();

  useBackButtonDismiss(isOpen, onClose);

  // ─── Filter credit cards & liquid payment sources ────────────────────────
  const creditCards = useMemo(
    () => accountObjects.filter((a) => a.kind === "credit_card" && !a.isArchived),
    [accountObjects]
  );

  const liquidSources = useMemo(
    () =>
      accountObjects.filter(
        (a) =>
          a.kind !== "credit_card" &&
          a.kind !== "investment" &&
          !a.isArchived
      ),
    [accountObjects]
  );

  // ─── Active selections ───────────────────────────────────────────────────
  const [selectedCardId, setSelectedCardId] = useState<string>("");
  const [sourceAccountId, setSourceAccountId] = useState<string>("");
  const [step, setStep] = useState<"edit" | "review" | "success">("edit");

  // Form inputs
  const [selectedStatementId, setSelectedStatementId] = useState<string | null>(null);
  const [preset, setPreset] = useState<CreditCardPaymentType>("custom");
  const [amount, setAmount] = useState<string>("");
  const [paymentDate, setPaymentDate] = useState<string>(() => formatLocalDate());
  const [note, setNote] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Inline "Record Statement" drawer state — initialize from prefill on frame 0
  // so opening in Record Statement mode never collides with the sheet entrance transition.
  const [showAddStatement, setShowAddStatement] = useState(
    () => Boolean(initialPrefill?.openStatementForm)
  );
  const [stDate, setStDate] = useState<string>(() => formatLocalDate());
  const [dueDate, setDueDate] = useState<string>(() =>
    formatLocalDate(new Date(Date.now() + 20 * 86400000))
  );
  const [closingBalance, setClosingBalance] = useState<string>("");
  const [minimumPayment, setMinimumPayment] = useState<string>("");
  const [stNote, setStNote] = useState<string>("");
  const [isSavingStatement, setIsSavingStatement] = useState(false);
  const paymentOperationIdRef = useRef<string | null>(null);
  const wasOpenRef = useRef(false);

  // Balances & pool reserves — gated on `isOpen` so this globally mounted
  // modal does zero full-ledger work while closed.
  const balancesData = useMemo(
    () =>
      isOpen
        ? calculateAccountBalances(accountObjects, transactions)
        : {
            breakdowns: [],
            balancesByName: {} as Record<string, number>,
            balancesById: {} as Record<string, number>,
            orphanedTransactions: [],
          },
    [isOpen, accountObjects, transactions]
  );

  const poolReservesMap = useMemo(
    () => (isOpen ? computeAccountPoolReserves(sharedPools) : new Map()),
    [isOpen, sharedPools]
  );

  // Resolve smart default amount & preset for a card when no explicit prefill amount exists
  const resolveDefaultForCard = useCallback(
    (cardId: string): { preset: CreditCardPaymentType; amount: string } => {
      const card = creditCards.find((c) => c.id === cardId || c.name === cardId);
      if (!card) return { preset: "custom", amount: "" };

      const bal =
        balancesData.balancesByName[card.name] ??
        (Number(card.openingBalance) || 0);
      const cardDebt = bal < 0 ? Math.round(Math.abs(bal) * 100) / 100 : 0;

      const cardStmts = statements
        .filter((s) => s.accountId === card.id || s.accountId === card.name)
        .sort((a, b) => new Date(b.statementDate).getTime() - new Date(a.statementDate).getTime());

      const unsettled = cardStmts.find(
        (s) =>
          !s.isSettled &&
          calculateStatementRemaining(s, creditCardPayments, creditCardAllocations) > 0.005
      );
      const stmtRem = unsettled
        ? calculateStatementRemaining(unsettled, creditCardPayments, creditCardAllocations)
        : 0;

      if (stmtRem > 0.005) {
        return { preset: "full_statement", amount: stmtRem.toFixed(2) };
      }
      if (cardDebt > 0) {
        return { preset: "full_outstanding", amount: cardDebt.toFixed(2) };
      }
      return { preset: "custom", amount: "" };
    },
    [creditCards, balancesData.balancesByName, statements, creditCardPayments, creditCardAllocations]
  );

  // ─── Initialize selected card and source ONLY on closed → open ───────────
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      setStep("edit");
      setSelectedStatementId(null);
      setPreset("custom");
      setAmount("");
      setNote("");
      setPaymentDate(formatLocalDate());
      setSourceAccountId("");
      setErrorMessage(null);
      setShowAddStatement(false);
      paymentOperationIdRef.current = null;
      return;
    }

    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    if (justOpened) {
      setStep("edit");
      setSelectedStatementId(null);
      setPaymentDate(formatLocalDate());
      setErrorMessage(null);
      setShowAddStatement(Boolean(initialPrefill?.openStatementForm));

      const targetCard = initialPrefill?.cardId || initialCardId;
      let resolvedCardId = "";
      if (targetCard && creditCards.some((c) => c.id === targetCard || c.name === targetCard)) {
        const match = creditCards.find((c) => c.id === targetCard || c.name === targetCard);
        resolvedCardId = match?.id || targetCard;
      } else if (creditCards.length > 0) {
        resolvedCardId =
          selectedCardId && creditCards.some((c) => c.id === selectedCardId)
            ? selectedCardId
            : creditCards[0].id || creditCards[0].name;
      }
      setSelectedCardId(resolvedCardId);

      const targetSource = initialPrefill?.sourceAccountId;
      if (targetSource && liquidSources.some((s) => s.id === targetSource || s.name === targetSource)) {
        const srcMatch = liquidSources.find((s) => s.id === targetSource || s.name === targetSource);
        setSourceAccountId(srcMatch?.id || targetSource);
      } else if (liquidSources.length > 0) {
        setSourceAccountId(liquidSources[0].id || liquidSources[0].name);
      } else {
        setSourceAccountId("");
      }

      if (initialPrefill && initialPrefill.amount !== undefined && initialPrefill.amount > 0) {
        setPreset(initialPrefill.paymentType ?? "custom");
        setAmount(Number(initialPrefill.amount).toFixed(2));
        setNote(initialPrefill.note ?? "");
      } else {
        const def = resolveDefaultForCard(resolvedCardId);
        setPreset(def.preset);
        setAmount(def.amount);
        setNote(initialPrefill?.note ?? "");
      }
    } else {
      // While open, only seed if empty (e.g. accounts arrived after open)
      if (!selectedCardId && creditCards.length > 0) {
        const fallbackCardId = creditCards[0].id || creditCards[0].name;
        setSelectedCardId(fallbackCardId);
        if (!initialPrefill?.amount) {
          const def = resolveDefaultForCard(fallbackCardId);
          setPreset(def.preset);
          setAmount(def.amount);
        }
      }
      if (!sourceAccountId && liquidSources.length > 0) {
        setSourceAccountId(liquidSources[0].id || liquidSources[0].name);
      }
    }
  }, [
    isOpen,
    initialCardId,
    initialPrefill,
    creditCards,
    liquidSources,
    selectedCardId,
    sourceAccountId,
    resolveDefaultForCard,
  ]);

  // Selected card object
  const currentCard = useMemo(
    () => creditCards.find((c) => c.id === selectedCardId || c.name === selectedCardId),
    [creditCards, selectedCardId]
  );

  // Selected source account object
  const currentSource = useMemo(
    () => liquidSources.find((s) => s.id === sourceAccountId || s.name === sourceAccountId),
    [liquidSources, sourceAccountId]
  );

  // Multi-currency resolution
  const cardCurrency = (currentCard?.currencyCode || currency).trim().toUpperCase();
  const sourceCurrency = (currentSource?.currencyCode || currency).trim().toUpperCase();
  const isCurrencyMismatch = cardCurrency !== sourceCurrency;

  // Live card debt: in balance engine, credit card debt is negative balance
  const currentCardDebt = useMemo(() => {
    if (!currentCard) return 0;
    const bal =
      balancesData.balancesByName[currentCard.name] ??
      (Number(currentCard.openingBalance) || 0);
    return bal < 0 ? Math.round(Math.abs(bal) * 100) / 100 : 0;
  }, [currentCard, balancesData]);

  // Source account live balance + Shared Pools spendable balance
  const sourceBalance = useMemo(() => {
    if (!currentSource) return 0;
    return (
      balancesData.balancesByName[currentSource.name] ??
      (Number(currentSource.openingBalance) || 0)
    );
  }, [currentSource, balancesData]);

  const sourceReserved = useMemo(() => {
    if (!currentSource) return 0;
    const key = currentSource.id || currentSource.name;
    const summary = poolReservesMap.get(key) || (currentSource.id ? poolReservesMap.get(currentSource.id) : undefined);
    return summary ? summary.totalReservedCents / 100 : 0;
  }, [currentSource, poolReservesMap]);

  const sourceSpendable = useMemo(
    () => Math.round((sourceBalance - sourceReserved) * 100) / 100,
    [sourceBalance, sourceReserved]
  );

  // Filter statements belonging to this card
  const cardStatements = useMemo(() => {
    if (!currentCard) return [];
    return statements
      .filter((s) => s.accountId === currentCard.id || s.accountId === currentCard.name)
      .sort((a, b) => new Date(b.statementDate).getTime() - new Date(a.statementDate).getTime());
  }, [statements, currentCard]);

  // Find latest active / unsettled statement
  const activeStatement = useMemo(() => {
    if (!selectedStatementId) {
      const unsettled = cardStatements.find(
        (s) =>
          !s.isSettled &&
          calculateStatementRemaining(s, creditCardPayments, creditCardAllocations) > 0
      );
      return unsettled || cardStatements[0] || null;
    }
    return cardStatements.find((s) => s.id === selectedStatementId) || null;
  }, [cardStatements, selectedStatementId, creditCardPayments, creditCardAllocations]);

  // Statement calculations
  const statementRemaining = useMemo(() => {
    if (!activeStatement) return 0;
    return calculateStatementRemaining(
      activeStatement,
      creditCardPayments,
      creditCardAllocations
    );
  }, [activeStatement, creditCardPayments, creditCardAllocations]);

  const minimumRemaining = useMemo(() => {
    if (!activeStatement) return 0;
    return calculateMinimumRemaining(
      activeStatement,
      creditCardPayments,
      creditCardAllocations
    );
  }, [activeStatement, creditCardPayments, creditCardAllocations]);

  const hasUnpaidStatement = Boolean(
    activeStatement && !activeStatement.isSettled && statementRemaining > 0.005
  );

  // Is statement overdue?
  const isStatementOverdue = useMemo(() => {
    if (!activeStatement || activeStatement.isSettled || statementRemaining <= 0) return false;
    const dueTime = dateKeyToUtcMs(activeStatement.dueDate);
    const todayTime = dateKeyToUtcMs(formatLocalDate());
    return dueTime < todayTime;
  }, [activeStatement, statementRemaining]);

  // Newer unbilled purchases after statement closing date
  const newerUnbilledPurchases = useMemo(() => {
    if (!activeStatement) return currentCardDebt;
    return Math.max(0, Math.round((currentCardDebt - statementRemaining) * 100) / 100);
  }, [currentCardDebt, statementRemaining, activeStatement]);

  // Auto-apply presets when preset button is clicked
  const handleSelectPreset = (p: CreditCardPaymentType) => {
    setPreset(p);
    setErrorMessage(null);
    NativeHaptics.lightTick();

    if (p === "full_statement") {
      setAmount(statementRemaining > 0 ? statementRemaining.toFixed(2) : "");
    } else if (p === "minimum_due") {
      setAmount(minimumRemaining > 0 ? minimumRemaining.toFixed(2) : "");
    } else if (p === "full_outstanding") {
      setAmount(currentCardDebt > 0 ? currentCardDebt.toFixed(2) : "");
    }
  };

  // Switch card handler
  const handleCardChange = (cardId: string) => {
    setSelectedCardId(cardId);
    setSelectedStatementId(null);
    const def = resolveDefaultForCard(cardId);
    setPreset(def.preset);
    setAmount(def.amount);
    setErrorMessage(null);
  };

  // Review validation
  const handleProceedToReview = () => {
    setErrorMessage(null);
    const num = Number(amount);
    if (isNaN(num) || num <= 0) {
      NativeHaptics.errorShake();
      setErrorMessage("Please enter a valid positive payment amount.");
      return;
    }
    if (!currentCard) {
      NativeHaptics.errorShake();
      setErrorMessage("Please select a credit card.");
      return;
    }
    if (!currentSource) {
      NativeHaptics.errorShake();
      setErrorMessage("Please select a source payment account.");
      return;
    }

    // Enforce matching currencies (unsupported cross-currency repayment)
    if (isCurrencyMismatch) {
      NativeHaptics.errorShake();
      setErrorMessage(
        `Cross-currency repayment is not supported. Source account currency (${sourceCurrency}) must match credit card currency (${cardCurrency}).`
      );
      return;
    }

    // Reject repayments when card has zero debt or positive credit balance
    if (currentCardDebt <= 0) {
      NativeHaptics.errorShake();
      setErrorMessage(
        `Credit card "${currentCard.name}" has no outstanding debt (${cardCurrency} 0.00). Repayments cannot be recorded for zero or positive credit balances.`
      );
      return;
    }

    // Check unsupported overpayment (> current outstanding debt)
    if (num > currentCardDebt + 0.01) {
      NativeHaptics.errorShake();
      setErrorMessage(
        `Payment amount (${cardCurrency} ${num.toFixed(2)}) exceeds current outstanding card debt (${cardCurrency} ${currentCardDebt.toFixed(2)}). Unsupported overpayment.`
      );
      return;
    }

    if (!paymentOperationIdRef.current) {
      paymentOperationIdRef.current = crypto.randomUUID();
    }
    NativeHaptics.successMedium();
    setStep("review");
  };

  // Confirm and execute payment
  const handleConfirmPayment = async () => {
    if (!currentCard || !currentSource) return;
    if (isOffline) {
      NativeHaptics.errorShake();
      setErrorMessage(
        "Credit card repayments require an active connection. Please connect to the internet."
      );
      return;
    }
    setIsSubmitting(true);
    setErrorMessage(null);

    if (!paymentOperationIdRef.current) {
      paymentOperationIdRef.current = crypto.randomUUID();
    }

    const numAmount = Number(amount);
    try {
      const res = await recordCreditCardPayment({
        accountId: currentCard.id || currentCard.name,
        sourceAccountId: currentSource.id || currentSource.name,
        statementId: activeStatement?.id || null,
        paymentDate,
        amount: numAmount,
        paymentType: preset,
        note: note ? note.trim() : undefined,
        operationId: paymentOperationIdRef.current,
      });

      if (res.success) {
        paymentOperationIdRef.current = null;
        NativeHaptics.successMedium();
        setStep("success");
        triggerToast(
          res.status === "pending_sync"
            ? "Payment saved locally (offline sync pending)"
            : "Credit card payment recorded successfully"
        );
      } else {
        NativeHaptics.errorShake();
        setErrorMessage(res.error || "Failed to record payment. Please try again.");
      }
    } catch (err) {
      NativeHaptics.errorShake();
      setErrorMessage(err instanceof Error ? err.message : "Failed to record payment. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Add statement handler
  const handleSaveStatement = async () => {
    if (!currentCard || isSavingStatement) return;
    const closing = Number(closingBalance);
    const minDue = Number(minimumPayment || 0);

    if (isNaN(closing) || closing <= 0) {
      NativeHaptics.errorShake();
      triggerToast("Please enter a valid statement closing balance.");
      return;
    }
    if (dateKeyToUtcMs(dueDate) < dateKeyToUtcMs(stDate)) {
      NativeHaptics.errorShake();
      triggerToast("Due date cannot be earlier than statement date.");
      return;
    }

    setIsSavingStatement(true);
    try {
      const res = await addCreditCardStatement({
        accountId: currentCard.id || currentCard.name,
        statementDate: stDate,
        dueDate,
        closingBalance: closing,
        minimumPayment: isNaN(minDue) ? 0 : minDue,
        note: stNote ? stNote.trim() : undefined,
      });

      if (res.success && res.statement) {
        NativeHaptics.successMedium();
        setShowAddStatement(false);
        setSelectedStatementId(res.statement.id);
        setClosingBalance("");
        setMinimumPayment("");
        setStNote("");
        setPreset("full_statement");
        setAmount(closing.toFixed(2));
      } else {
        triggerToast(res.error || "Failed to record statement.");
      }
    } catch {
      triggerToast("Failed to record statement.");
    } finally {
      setIsSavingStatement(false);
    }
  };

  // Reset form
  const handleResetForm = () => {
    setStep("edit");
    const def = resolveDefaultForCard(selectedCardId);
    setPreset(def.preset);
    setAmount(def.amount);
    setNote("");
    setErrorMessage(null);
    paymentOperationIdRef.current = null;
  };

  // Drag handle for bottom sheet
  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 100) {
      onClose();
    }
  };

  // Keyboard accessibility: dismiss modal on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cc-payment-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={BACKDROP_TRANSITION}
            onClick={onClose}
            aria-hidden="true"
            className="absolute inset-0 bg-black/50"
          />
          <motion.div
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.5 }}
            onDragEnd={handleDragEnd}
            variants={SHEET_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            className="relative z-10 bg-card glass-modal w-full max-w-lg rounded-t-[2rem] sm:rounded-[2.5rem] shadow-heavy border border-border/50 max-h-[92dvh] flex flex-col overflow-hidden text-foreground will-change-transform"
          >
            {/* Header */}
            <div className="shrink-0 pt-3 px-5 pb-3.5 border-b border-border/30 bg-muted/20 relative">
              <div
                onPointerDown={(e) => dragControls.start(e)}
                className="w-full py-1 -mt-1 mb-2 flex justify-center cursor-grab active:cursor-grabbing touch-none sm:hidden"
                aria-hidden="true"
              >
                <div className="w-12 h-1.5 bg-muted-foreground/30 rounded-full" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-9 h-9 rounded-2xl flex items-center justify-center text-white shadow-soft shrink-0"
                    style={{ backgroundColor: accentColor || "#3b82f6" }}
                  >
                    <CreditCard className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h2 id="cc-payment-modal-title" className="text-base sm:text-lg font-black tracking-tight leading-tight truncate">
                      Pay Credit Card
                    </h2>
                    <p className="text-[11px] font-semibold text-muted-foreground truncate">
                      {currentCard ? `${currentCard.name}${currentCard.cardDetails?.cardLastFour ? ` ••${currentCard.cardDetails.cardLastFour}` : ""}` : "Card repayment"}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close payment modal"
                  className="p-2 hover:bg-muted rounded-full text-muted-foreground transition-colors shrink-0"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Scrollable Body Content */}
            <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar p-5 pb-6 space-y-4">
              {creditCards.length === 0 ? (
                <div className="text-center py-12 px-4 space-y-3 pb-[calc(2rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-12">
                  <div className="w-12 h-12 rounded-2xl bg-muted flex items-center justify-center mx-auto text-muted-foreground">
                    <CreditCard className="w-6 h-6" />
                  </div>
                  <h3 className="font-bold text-base">No Credit Cards Configured</h3>
                  <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                    Add a credit card account from Profile → Manage Accounts to track limits, statements, and repayments.
                  </p>
                </div>
              ) : step === "success" ? (
                /* Success State */
                <div className="text-center py-8 px-4 space-y-4">
                  <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center mx-auto shadow-soft">
                    <CheckCircle2 className="w-10 h-10" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-xl font-black tracking-tight">Payment Recorded!</h3>
                    <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                      Repayment transfer posted. Card liability and bank balance are updated.
                    </p>
                  </div>
                  {isOffline && (
                    <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-600 dark:text-amber-400 text-xs font-semibold flex items-center gap-2 justify-center">
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>Saved locally. Will sync automatically once back online.</span>
                    </div>
                  )}
                </div>
              ) : step === "review" ? (
                /* Confirmation Summary Step */
                <div className="space-y-4">
                  <div className="p-4 bg-muted/30 rounded-2xl border border-border/60 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border/40 pb-2">
                      Confirm Repayment
                    </h3>

                    <div className="flex justify-between items-center text-sm">
                      <span className="text-muted-foreground">From Account</span>
                      <span className="font-bold text-foreground">{currentSource?.name}</span>
                    </div>

                    <div className="flex justify-between items-center text-sm">
                      <span className="text-muted-foreground">To Credit Card</span>
                      <span className="font-bold text-foreground">
                        {currentCard?.name} {currentCard?.cardDetails?.cardLastFour ? `(•• ${currentCard.cardDetails.cardLastFour})` : ""}
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-sm">
                      <span className="text-muted-foreground">Payment Date</span>
                      <span className="font-bold text-foreground">{paymentDate}</span>
                    </div>

                    <div className="flex justify-between items-center text-sm">
                      <span className="text-muted-foreground">Payment Type</span>
                      <span className="font-bold text-primary uppercase text-xs">
                        {preset.replace("_", " ")}
                      </span>
                    </div>

                    {activeStatement && (
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-muted-foreground">Statement Cycle</span>
                        <span className="font-semibold text-foreground text-xs">
                          {activeStatement.statementDate} (Due {activeStatement.dueDate})
                        </span>
                      </div>
                    )}

                    {note.trim() && (
                      <div className="flex justify-between items-center text-sm gap-3">
                        <span className="text-muted-foreground shrink-0">Note</span>
                        <span className="font-medium text-foreground text-xs truncate">
                          {note.trim()}
                        </span>
                      </div>
                    )}

                    <div className="pt-2 border-t border-border/40 flex justify-between items-center">
                      <span className="font-bold text-foreground">Payment Amount</span>
                      <span className="text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono">
                        {cardCurrency} {Number(amount).toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {/* Impact projection */}
                  <div className="p-3.5 bg-blue-500/10 border border-blue-500/20 rounded-2xl text-xs space-y-1.5 text-blue-600 dark:text-blue-300">
                    <div className="flex items-center gap-1.5 font-bold">
                      <Info className="w-4 h-4 shrink-0" />
                      <span>Projected Post-Payment Balances</span>
                    </div>
                    <div className="flex justify-between pl-5">
                      <span>{currentSource?.name} Total Balance:</span>
                      <span className="font-mono font-bold">
                        {sourceCurrency} {(sourceBalance - Number(amount)).toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between pl-5">
                      <span>{currentCard?.name} Outstanding:</span>
                      <span className="font-mono font-bold">
                        {cardCurrency} {Math.max(0, currentCardDebt - Number(amount)).toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                /* Main Form View */
                <div className="space-y-4">
                  {/* 1. Credit Card Picker (only if multiple cards) */}
                  {creditCards.length > 1 && (
                    <div>
                      <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1.5">
                        Credit Card
                      </label>
                      <div className="flex gap-2 overflow-x-auto hide-scrollbar pb-1">
                        {creditCards.map((card) => {
                          const isSelected = (card.id || card.name) === selectedCardId;
                          const cardDebt =
                            balancesData.balancesByName[card.name] < 0
                              ? Math.abs(balancesData.balancesByName[card.name])
                              : 0;
                          const cCur = (card.currencyCode || currency).trim().toUpperCase();
                          return (
                            <button
                              key={card.id || card.name}
                              type="button"
                              onClick={() => handleCardChange(card.id || card.name)}
                              className={cn(
                                "flex-1 min-w-[140px] p-3 rounded-2xl border text-left transition-all shrink-0",
                                isSelected
                                  ? "border-primary bg-primary/5 shadow-soft"
                                  : "border-border/60 bg-muted/20 hover:border-border"
                              )}
                            >
                              <div className="flex items-center justify-between gap-1 mb-0.5">
                                <span className="text-xs font-bold text-foreground truncate block">
                                  {card.name}
                                </span>
                                {card.cardDetails?.cardLastFour && (
                                  <span className="text-[10px] font-mono text-muted-foreground">
                                    ••{card.cardDetails.cardLastFour}
                                  </span>
                                )}
                              </div>
                              <span
                                className={cn(
                                  "text-xs font-black font-mono block",
                                  cardDebt > 0 ? "text-rose-500" : "text-emerald-500"
                                )}
                              >
                                {cCur} {cardDebt.toFixed(2)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 2. Compact Statement & Outstanding Bar + Inline Statement Drawer */}
                  <div className="p-3.5 bg-muted/20 rounded-2xl border border-border/60 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <FileText className="w-4 h-4 text-primary shrink-0" />
                        <span>
                          Outstanding:{" "}
                          <span className="font-mono font-black">
                            {cardCurrency} {currentCardDebt.toFixed(2)}
                          </span>
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAddStatement(!showAddStatement)}
                        className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1 shrink-0"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        <span>{showAddStatement ? "Cancel" : "Record Statement"}</span>
                      </button>
                    </div>

                    {/* Inline Statement Form — GPU-only fade/slide, never animates height */}
                    {showAddStatement && (
                      <motion.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.18, ease: IOS_EASE }}
                        className="p-3.5 bg-card rounded-xl border border-border space-y-3"
                      >
                        <span className="text-xs font-bold text-foreground block">
                          Record Issued Statement
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] font-bold text-muted-foreground block mb-1">
                              Statement Date
                            </label>
                            <CustomDatePicker value={stDate} onChange={setStDate} />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-muted-foreground block mb-1">
                              Due Date
                            </label>
                            <CustomDatePicker value={dueDate} onChange={setDueDate} />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] font-bold text-muted-foreground block mb-1">
                              Closing Balance ({cardCurrency})
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              placeholder="500.00"
                              value={closingBalance}
                              onChange={(e) => setClosingBalance(e.target.value)}
                              className="w-full bg-muted px-3 py-2 rounded-xl text-xs font-semibold outline-none border border-border text-foreground"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-muted-foreground block mb-1">
                              Minimum Due ({cardCurrency})
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              placeholder="50.00"
                              value={minimumPayment}
                              onChange={(e) => setMinimumPayment(e.target.value)}
                              className="w-full bg-muted px-3 py-2 rounded-xl text-xs font-semibold outline-none border border-border text-foreground"
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isSavingStatement}
                          onClick={handleSaveStatement}
                          className="w-full py-2 bg-primary text-white text-xs font-bold rounded-xl shadow-sm transition-all"
                        >
                          {isSavingStatement ? "Saving..." : "Save Statement"}
                        </button>
                      </motion.div>
                    )}

                    {/* Statement Selection Dropdown if multiple exist */}
                    {cardStatements.length > 1 && !showAddStatement && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-muted-foreground font-semibold">Cycle:</span>
                        <select
                          value={activeStatement?.id || ""}
                          onChange={(e) => setSelectedStatementId(e.target.value)}
                          className="bg-card text-xs font-semibold px-2 py-1 rounded-lg border border-border outline-none text-foreground flex-1"
                        >
                          {cardStatements.map((st) => (
                            <option key={st.id} value={st.id}>
                              Stmt: {st.statementDate} (Due {st.dueDate}) — {st.isSettled ? "Settled" : `${cardCurrency} ${st.closingBalance}`}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Active statement summary (only shown when a statement exists) */}
                    {activeStatement && (
                      activeStatement.isSettled || statementRemaining <= 0 ? (
                        <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-600 dark:text-emerald-400 flex items-center justify-between text-xs font-bold">
                          <span className="flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Statement Settled</span>
                          </span>
                          {newerUnbilledPurchases > 0 && (
                            <span className="text-[11px] font-mono">
                              {cardCurrency} {newerUnbilledPurchases.toFixed(2)} unbilled
                            </span>
                          )}
                        </div>
                      ) : isStatementOverdue ? (
                        <div className="p-2.5 bg-rose-500/10 border border-rose-500/30 rounded-xl space-y-1 text-rose-500">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className="flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>Statement Overdue</span>
                            </span>
                            <span className="font-mono text-[11px]">Due {activeStatement.dueDate}</span>
                          </div>
                          <div className="flex justify-between text-[11px] font-medium">
                            <span>Remaining: {cardCurrency} {statementRemaining.toFixed(2)}</span>
                            {minimumRemaining > 0 && (
                              <span>Min: {cardCurrency} {minimumRemaining.toFixed(2)}</span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl space-y-1 text-amber-600 dark:text-amber-400">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className="flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>Statement Due</span>
                            </span>
                            <span className="font-mono text-[11px]">Due {activeStatement.dueDate}</span>
                          </div>
                          <div className="flex justify-between text-[11px] font-medium">
                            <span>Remaining: {cardCurrency} {statementRemaining.toFixed(2)}</span>
                            {minimumRemaining > 0 && (
                              <span>Min: {cardCurrency} {minimumRemaining.toFixed(2)}</span>
                            )}
                          </div>
                        </div>
                      )
                    )}
                  </div>

                  {/* 3. Smart Payment Presets */}
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1.5">
                      Amount Preset
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {hasUnpaidStatement && (
                        <button
                          type="button"
                          onClick={() => handleSelectPreset("full_statement")}
                          className={cn(
                            "p-3 rounded-2xl border text-left transition-all",
                            preset === "full_statement"
                              ? "border-primary bg-primary/10 shadow-sm"
                              : "border-border/60 bg-muted/20 hover:border-border"
                          )}
                        >
                          <span className="text-xs font-bold text-foreground block">
                            Remaining Statement
                          </span>
                          <span className="text-xs font-black font-mono block text-foreground mt-0.5">
                            {cardCurrency} {statementRemaining.toFixed(2)}
                          </span>
                        </button>
                      )}

                      {hasUnpaidStatement && minimumRemaining > 0.005 && (
                        <button
                          type="button"
                          onClick={() => handleSelectPreset("minimum_due")}
                          className={cn(
                            "p-3 rounded-2xl border text-left transition-all",
                            preset === "minimum_due"
                              ? "border-primary bg-primary/10 shadow-sm"
                              : "border-border/60 bg-muted/20 hover:border-border"
                          )}
                        >
                          <span className="text-xs font-bold text-foreground block">
                            Minimum Due
                          </span>
                          <span className="text-xs font-black font-mono block text-foreground mt-0.5">
                            {cardCurrency} {minimumRemaining.toFixed(2)}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={currentCardDebt <= 0}
                        onClick={() => handleSelectPreset("full_outstanding")}
                        className={cn(
                          "p-3 rounded-2xl border text-left transition-all",
                          preset === "full_outstanding"
                            ? "border-primary bg-primary/10 shadow-sm"
                            : "border-border/60 bg-muted/20 hover:border-border",
                          currentCardDebt <= 0 && "opacity-40 cursor-not-allowed"
                        )}
                      >
                        <span className="text-xs font-bold text-foreground block">
                          Full Outstanding
                        </span>
                        <span className="text-xs font-black font-mono block text-foreground mt-0.5">
                          {cardCurrency} {currentCardDebt.toFixed(2)}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectPreset("custom")}
                        className={cn(
                          "p-3 rounded-2xl border text-left transition-all",
                          preset === "custom"
                            ? "border-primary bg-primary/10 shadow-sm"
                            : "border-border/60 bg-muted/20 hover:border-border"
                        )}
                      >
                        <span className="text-xs font-bold text-foreground block">
                          Custom Amount
                        </span>
                        <span className="text-xs font-bold text-muted-foreground block mt-0.5">
                          Any amount
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* 4. Payment Amount Input */}
                  <div>
                    <div className="flex justify-between items-center mb-1.5">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        Payment Amount ({cardCurrency})
                      </label>
                      {preset === "minimum_due" && (
                        <span className="text-[10px] text-amber-500 font-semibold">
                          Does not settle full statement
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-muted-foreground">
                        {cardCurrency}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        aria-invalid={!!errorMessage}
                        value={amount}
                        onChange={(e) => {
                          setAmount(e.target.value);
                          setPreset("custom");
                          setErrorMessage(null);
                        }}
                        className={cn(
                          "w-full bg-muted/30 border pl-14 pr-4 py-3 rounded-2xl text-lg font-black outline-none transition-all font-mono",
                          errorMessage && (isNaN(Number(amount)) || Number(amount) <= 0 || (currentCardDebt > 0 && Number(amount) > currentCardDebt + 0.01))
                            ? "border-rose-500/80 ring-2 ring-rose-500/20 text-rose-500"
                            : "border-border/80 focus:border-primary text-foreground"
                        )}
                      />
                    </div>

                    {/* Zero Debt Notice Banner */}
                    {currentCardDebt <= 0 && currentCard && (
                      <div className="mt-2.5 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl text-xs space-y-1 text-emerald-700 dark:text-emerald-400">
                        <div className="flex items-center gap-1.5 font-bold">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>No Outstanding Debt</span>
                        </div>
                        <p className="text-[11px] leading-relaxed">
                          <strong>{currentCard.name}</strong> has {cardCurrency} 0.00 outstanding.
                        </p>
                      </div>
                    )}

                    {/* Unsupported Cross-Currency Repayment Notice Banner */}
                    {isCurrencyMismatch && (
                      <div className="mt-2.5 p-3 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-xs space-y-1 text-amber-700 dark:text-amber-400">
                        <div className="flex items-center gap-1.5 font-bold">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>Currency Mismatch</span>
                        </div>
                        <p className="text-[11px] leading-relaxed">
                          Card is in <strong>{cardCurrency}</strong> while <strong>{currentSource?.name}</strong> is in <strong>{sourceCurrency}</strong>. Select a {cardCurrency} source account.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* 5. Payment Source Account (showing Spendable / Free balance) */}
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1.5">
                      Pay From
                    </label>
                    <div className="flex gap-2 overflow-x-auto hide-scrollbar pb-1">
                      {liquidSources.map((acc) => {
                        const isSelected = (acc.id || acc.name) === sourceAccountId;
                        const totalBal =
                          balancesData.balancesByName[acc.name] ??
                          (Number(acc.openingBalance) || 0);
                        const accKey = acc.id || acc.name;
                        const reserve =
                          poolReservesMap.get(accKey) ||
                          (acc.id ? poolReservesMap.get(acc.id) : undefined);
                        const reservedCents = reserve?.totalReservedCents ?? 0;
                        const spendableBal = (Math.round(totalBal * 100) - reservedCents) / 100;
                        const reservedBal = reservedCents / 100;
                        const accCur = (acc.currencyCode || currency).trim().toUpperCase();
                        return (
                          <button
                            key={accKey}
                            type="button"
                            onClick={() => {
                              setSourceAccountId(accKey);
                              setErrorMessage(null);
                            }}
                            className={cn(
                              "flex-1 min-w-[140px] p-2.5 rounded-2xl border text-left transition-all shrink-0",
                              isSelected
                                ? "border-primary bg-primary/5 shadow-soft"
                                : "border-border/60 bg-muted/20 hover:border-border"
                            )}
                          >
                            <span className="text-xs font-bold text-foreground truncate block">
                              {acc.name}
                            </span>
                            <span
                              className={cn(
                                "text-[10px] font-mono font-semibold block mt-0.5",
                                spendableBal < 0 ? "text-rose-500" : "text-muted-foreground"
                              )}
                            >
                              {accCur} {spendableBal.toFixed(2)} free
                            </span>
                            {reservedBal > 0 && (
                              <span className="text-[9px] font-mono text-amber-600 dark:text-amber-400 block">
                                {accCur} {reservedBal.toFixed(2)} pool reserved
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Non-blocking Source Balance Warnings */}
                    {!isCurrencyMismatch && Number(amount) > sourceBalance && sourceBalance > 0 ? (
                      <div className="mt-2 p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-600 dark:text-amber-400 text-xs flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          Exceeds {currentSource?.name} balance ({sourceCurrency} {sourceBalance.toFixed(2)}).
                        </span>
                      </div>
                    ) : !isCurrencyMismatch &&
                      !initialPrefill?.sourceAccountId &&
                      sourceReserved > 0 &&
                      Number(amount) > sourceSpendable ? (
                      <div className="mt-2 p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-600 dark:text-amber-400 text-xs flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          Uses Shared Pool reserved funds ({sourceCurrency} {sourceSpendable.toFixed(2)} free).
                        </span>
                      </div>
                    ) : null}
                  </div>

                  {/* 6. Payment Date & Optional Note */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1.5">
                        Payment Date
                      </label>
                      <CustomDatePicker value={paymentDate} onChange={setPaymentDate} />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1.5">
                        Note (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Monthly settlement"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="w-full bg-muted/30 border border-border/80 px-3 py-2.5 rounded-2xl text-xs font-semibold outline-none text-foreground"
                      />
                    </div>
                  </div>

                  {/* Offline Notice Banner */}
                  {isOffline && (
                    <div
                      role="status"
                      className="p-3.5 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-amber-600 dark:text-amber-400 text-xs font-medium flex items-center gap-2.5 animate-in fade-in slide-in-from-top-1 duration-200"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
                      <span>
                        Offline mode: an active connection is required to submit repayments.
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sticky Bottom Footer */}
            {creditCards.length > 0 && (
              <div className="shrink-0 border-t border-border/40 bg-card px-5 pt-3 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-4 space-y-2.5">
                {errorMessage && step !== "success" && (
                  <div
                    role="alert"
                    className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-500 text-xs font-semibold flex items-center gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {step === "success" ? (
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={handleResetForm}
                      className="flex-1 py-3 text-xs font-bold bg-muted hover:bg-border rounded-xl transition-colors"
                    >
                      Another Payment
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="flex-1 py-3 text-xs font-bold text-white bg-primary rounded-xl transition-all shadow-soft"
                    >
                      Done
                    </button>
                  </div>
                ) : step === "review" ? (
                  <div className="flex gap-3">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => {
                        paymentOperationIdRef.current = null;
                        setStep("edit");
                      }}
                      className="flex-1 py-3.5 text-xs font-bold bg-muted hover:bg-border rounded-2xl transition-colors disabled:opacity-50"
                    >
                      Back to Edit
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting || isOffline}
                      onClick={handleConfirmPayment}
                      className={cn(
                        "flex-1 py-3.5 text-xs font-bold rounded-2xl transition-all shadow-soft flex items-center justify-center gap-2",
                        isOffline
                          ? "bg-muted text-muted-foreground cursor-not-allowed opacity-60"
                          : "bg-primary text-white hover:opacity-95 cursor-pointer disabled:opacity-50"
                      )}
                    >
                      {isOffline ? (
                        <span>Offline — Connect</span>
                      ) : isSubmitting ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                          <span>Posting...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4" />
                          <span>Confirm & Pay</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isOffline || isCurrencyMismatch || currentCardDebt <= 0}
                    onClick={handleProceedToReview}
                    className={cn(
                      "w-full py-3.5 rounded-2xl font-bold text-sm shadow-soft transition-all flex items-center justify-center gap-2",
                      isOffline || isCurrencyMismatch || currentCardDebt <= 0
                        ? "bg-muted text-muted-foreground cursor-not-allowed opacity-60"
                        : "bg-primary text-white hover:opacity-95 cursor-pointer"
                    )}
                  >
                    {isOffline ? (
                      <span>Offline — Connect to Submit</span>
                    ) : currentCardDebt <= 0 ? (
                      <span>No Outstanding Debt</span>
                    ) : isCurrencyMismatch ? (
                      <span>Select {cardCurrency} Payment Source</span>
                    ) : (
                      <>
                        <span>Review Payment</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
