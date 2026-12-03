"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { WifiOff, RefreshCw } from "lucide-react";
import BottomNav from "./BottomNav";
import AuthGate from "./AuthGate";
import DesktopSidebar from "./DesktopSidebar";
import { useAuthPrefs, useSyncStatus, useUIActions, useUIStatus } from "@/lib/context";
import { NativeHaptics } from "@/lib/haptics";
import { dismissTopModal } from "@/lib/modalBackStack";

// Lazy-load secondary/auth modals so they do not bloat the initial cold-start chunk
const TransactionModal = dynamic(() => import("./TransactionModal"), { ssr: false });
const CreditCardPaymentModal = dynamic(() => import("./CreditCardPaymentModal"), { ssr: false });
const AuthScreen = dynamic(() => import("./AuthScreen"), { ssr: false });
const InstallPrompt = dynamic(() => import("./InstallPrompt"), { ssr: false });

/**
 * Isolated leaf overlay subscribing to volatile `toast`, `isOffline`, and
 * `isSyncing` so UI ticks never re-render the main AppLayout shell or pages.
 */
function VolatileStatusOverlays({ unauthenticated = false }: { unauthenticated?: boolean }) {
  const { toast } = useUIStatus();
  const { isOffline, isSyncing } = useSyncStatus();

  return (
    <>
      <AnimatePresence>
        {isOffline ? (
          <motion.div
            key="offline-pill"
            initial={{ y: -20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -20, opacity: 0 }}
            transition={{ duration: 0.2 }}
            role="status"
            aria-live="polite"
            className="fixed top-[calc(0.5rem+var(--safe-area-inset-top,env(safe-area-inset-top,0px)))] sm:top-3 left-1/2 -translate-x-1/2 z-[9990] flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/90 dark:bg-amber-600/90 text-white backdrop-blur-md shadow-md text-[11px] font-bold tracking-tight pointer-events-none"
          >
            <WifiOff className="w-3 h-3 text-white shrink-0" />
            <span>Offline — Changes saved locally</span>
          </motion.div>
        ) : !unauthenticated && isSyncing && !toast ? (
          <motion.div
            key="syncing-pill"
            initial={{ y: -12, opacity: 0 }}
            animate={{ y: 0, opacity: 0.9 }}
            exit={{ y: -12, opacity: 0 }}
            transition={{ duration: 0.18 }}
            role="status"
            aria-live="polite"
            className="fixed top-[calc(0.5rem+var(--safe-area-inset-top,env(safe-area-inset-top,0px)))] sm:top-3 left-1/2 -translate-x-1/2 z-[40] flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-card/85 text-muted-foreground border border-border/50 glass-chrome shadow-sm text-[10px] font-semibold tracking-tight pointer-events-none"
          >
            <RefreshCw className="w-2.5 h-2.5 animate-spin shrink-0" aria-hidden="true" />
            <span>Syncing…</span>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ y: -50, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -50, opacity: 0 }}
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="fixed pt-[calc(1.5rem+var(--safe-area-inset-top,env(safe-area-inset-top,0px)))] lg:pt-8 top-0 left-0 right-0 z-[10000] flex justify-center px-4 pointer-events-none"
          >
            <div className="bg-foreground text-background px-6 py-3 rounded-full shadow-heavy font-bold text-sm tracking-wide flex gap-2 items-center text-center">
              <span className="text-emerald-400" aria-hidden="true">
                {unauthenticated ? "⚡" : "✅"}
              </span>{" "}
              {toast.message}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/**
 * Isolated pull-to-refresh controller subscribing to volatile `isOffline` /
 * `isSyncing` so `AppLayout` and page children do not re-render on sync ticks.
 */
function PullToRefreshController({
  scrollContainerRef,
}: {
  scrollContainerRef: React.RefObject<HTMLElement | null>;
}) {
  const { refreshAllData, isOffline, isSyncing } = useSyncStatus();
  const [pullDistance, setPullDistance] = useState(0);
  const stateRef = useRef({
    isOffline,
    isSyncing,
    refreshAllData,
    pullDistance: 0,
  });

  useEffect(() => {
    stateRef.current = {
      isOffline,
      isSyncing,
      refreshAllData,
      pullDistance,
    };
  }, [isOffline, isSyncing, refreshAllData, pullDistance]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const THRESHOLD_PX = 72;
    const MAX_PULL_PX = 104;
    let tracking = false;
    let startX = 0;
    let startY = 0;

    const hasScrolledAncestor = (target: EventTarget | null): boolean => {
      let node = target instanceof HTMLElement ? target : null;
      while (node && node !== el) {
        if (node.scrollTop > 0) return true;
        node = node.parentElement;
      }
      return false;
    };

    const onTouchStart = (e: TouchEvent) => {
      tracking = false;
      if (e.touches.length !== 1) return;
      const s = stateRef.current;
      if (s.isOffline || s.isSyncing) return;
      if (el.scrollTop > 0 || window.scrollY > 0) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (hasScrolledAncestor(e.target)) return;

      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;

      if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
        if (stateRef.current.pullDistance > 0) {
          stateRef.current.pullDistance = 0;
          setPullDistance(0);
        }
        if (dy < -8 || Math.abs(dx) > 16) tracking = false;
        return;
      }

      if (dy > 12 && dy > Math.abs(dx) * 1.5) {
        const clamped = Math.min(MAX_PULL_PX, (dy - 12) * 0.55);
        stateRef.current.pullDistance = clamped;
        setPullDistance(clamped);
      }
    };

    const onTouchEnd = () => {
      if (!tracking) return;
      tracking = false;
      const finalPull = stateRef.current.pullDistance;
      stateRef.current.pullDistance = 0;
      setPullDistance(0);

      if (finalPull >= THRESHOLD_PX && !stateRef.current.isOffline && !stateRef.current.isSyncing) {
        NativeHaptics.lightTick();
        void stateRef.current.refreshAllData();
      }
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: true });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [scrollContainerRef]);

  if (pullDistance <= 4) return null;

  const ready = pullDistance >= 72;
  return (
    <div
      aria-hidden="true"
      style={{ transform: `translate(-50%, ${Math.min(48, pullDistance * 0.55)}px)` }}
      className="fixed top-[calc(0.5rem+var(--safe-area-inset-top,env(safe-area-inset-top,0px)))] left-1/2 z-[45] flex items-center gap-1.5 px-3 py-1 rounded-full bg-card/95 text-foreground border border-border/60 glass-chrome shadow-md text-[11px] font-bold pointer-events-none"
    >
      <RefreshCw
        className={`w-3 h-3 shrink-0 transition-transform ${ready ? "rotate-180 text-primary" : "text-muted-foreground"}`}
      />
      <span>{ready ? "Release to refresh" : "Pull to refresh"}</span>
    </div>
  );
}

/**
 * Isolated leaf managing modal visibility + Android hardware Back button
 * dismissal priority (closes open modals before navigating or exiting).
 */
function GlobalModalsHost() {
  const {
    showTransactionModal,
    editTransactionId,
    showCreditCardPaymentModal,
    activePaymentCardId,
    paymentPrefill,
  } = useUIStatus();
  const {
    setShowTransactionModal,
    setEditTransactionId,
    closeCreditCardPayment,
  } = useUIActions();
  const { isOffline } = useSyncStatus();
  const router = useRouter();

  const modalStateRef = useRef({
    showTransactionModal,
    editTransactionId,
    showCreditCardPaymentModal,
  });
  useEffect(() => {
    modalStateRef.current = {
      showTransactionModal,
      editTransactionId,
      showCreditCardPaymentModal,
    };
  }, [showTransactionModal, editTransactionId, showCreditCardPaymentModal]);

  // Capacitor hardware back button: dismiss open modals first, then router.back / exitApp
  useEffect(() => {
    let cancelled = false;
    let handle: { remove: () => Promise<void> } | null = null;
    try {
      import("@capacitor/app")
        .then(async ({ App }) => {
          const listener = await App.addListener("backButton", ({ canGoBack }: { canGoBack: boolean }) => {
            if (dismissTopModal()) {
              return;
            }
            const m = modalStateRef.current;
            if (m.showCreditCardPaymentModal) {
              closeCreditCardPayment();
              return;
            }
            if (m.showTransactionModal || m.editTransactionId) {
              setShowTransactionModal(false);
              setEditTransactionId(null);
              return;
            }
            if (canGoBack) {
              router.back();
            } else {
              App.exitApp();
            }
          });
          if (cancelled) {
            listener.remove().catch(() => { });
          } else {
            handle = listener;
          }
        })
        .catch(() => { });
    } catch { }
    return () => {
      cancelled = true;
      handle?.remove().catch(() => { });
    };
  }, [router, setEditTransactionId, closeCreditCardPayment, setShowTransactionModal]);

  const isTxModalOpen = showTransactionModal || editTransactionId !== null;

  return (
    <>
      {isTxModalOpen && (
        <TransactionModal
          isOpen={showTransactionModal}
          editTransactionId={editTransactionId}
          onClose={() => setShowTransactionModal(false)}
        />
      )}
      {showCreditCardPaymentModal && (
        <CreditCardPaymentModal
          isOpen={showCreditCardPaymentModal}
          onClose={closeCreditCardPayment}
          initialCardId={activePaymentCardId}
          initialPrefill={paymentPrefill}
          isOffline={isOffline}
        />
      )}
    </>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const {
    session,
    authLoading,
    isLiquidGlassEnabled,
    accentColor,
  } = useAuthPrefs();
  const {
    setShowTransactionModal,
    setEditTransactionId,
    closeCreditCardPayment,
  } = useUIActions();
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement | null>(null);

  // Global desktop keyboard shortcut: Press "N" to quickly add transaction
  // Disabled when unauthenticated or when AuthGate PIN lock is active.
  useEffect(() => {
    if (!session) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target as HTMLElement)?.isContentEditable
      ) {
        return;
      }
      if (document.querySelector('[data-auth-locked="true"]')) return;
      if ((e.key === "n" || e.key === "N") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setShowTransactionModal(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [session, setShowTransactionModal]);

  useEffect(() => {
    setShowTransactionModal(false);
    setEditTransactionId(null);
    closeCreditCardPayment();
  }, [pathname, setShowTransactionModal, setEditTransactionId, closeCreditCardPayment]);

  useEffect(() => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme === "dark") {
      document.documentElement.classList.add("dark");
    } else if (savedTheme === "light") {
      document.documentElement.classList.remove("dark");
    }
    if (localStorage.getItem("amoled") === "true") {
      document.documentElement.classList.add("amoled");
    }
    const savedGlass = localStorage.getItem("liquid_glass_enabled");
    document.documentElement.classList.toggle("theme-liquid-glass", savedGlass !== "false");
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("theme-liquid-glass", isLiquidGlassEnabled);
  }, [isLiquidGlassEnabled]);

  useEffect(() => {
    document.documentElement.style.setProperty("--accent", accentColor || "#3b82f6");
  }, [accentColor]);

  // Dynamic SystemBars status bar contrast sync (native Capacitor only)
  useEffect(() => {
    let observer: MutationObserver | null = null;
    let cancelled = false;

    const initSystemBars = async () => {
      try {
        const { Capacitor, SystemBars, SystemBarsStyle } = await import("@capacitor/core");
        if (cancelled || !Capacitor.isNativePlatform()) return;

        const updateSystemBars = async () => {
          try {
            const isDark =
              document.documentElement.classList.contains("dark") ||
              document.documentElement.classList.contains("amoled");
            await SystemBars.setStyle({
              style: isDark ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
            });
          } catch { }
        };

        void updateSystemBars();
        observer = new MutationObserver(() => {
          void updateSystemBars();
        });
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["class"],
        });
      } catch {
        /* non-capacitor web environment */
      }
    };

    void initSystemBars();
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, []);

  // Block Android WebView long-press context menu
  useEffect(() => {
    const prevent = (e: MouseEvent) => e.preventDefault();
    window.addEventListener("contextmenu", prevent);
    return () => window.removeEventListener("contextmenu", prevent);
  }, []);

  // App-Switcher Privacy Blur
  useEffect(() => {
    let cancelled = false;
    let handle: { remove: () => Promise<void> } | null = null;
    try {
      import("@capacitor/app")
        .then(async ({ App }) => {
          const listener = await App.addListener("appStateChange", ({ isActive }: { isActive: boolean }) => {
            const el = document.getElementById("app-privacy-blur");
            if (el) el.style.display = isActive ? "none" : "block";
          });
          if (cancelled) {
            listener.remove().catch(() => { });
          } else {
            handle = listener;
          }
        })
        .catch(() => { });
    } catch { }
    return () => {
      cancelled = true;
      handle?.remove().catch(() => { });
    };
  }, []);

  if (authLoading) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="relative w-full min-h-[100dvh] bg-background flex items-center justify-center p-4 overflow-x-hidden pt-safe pb-safe">
        <AuthScreen />
        <InstallPrompt />
        <VolatileStatusOverlays unauthenticated />
      </div>
    );
  }

  return (
    <AuthGate>
      <div className="relative w-full min-h-[100dvh] bg-background app-shell-canvas flex flex-col lg:flex-row overflow-x-hidden">
        <div aria-hidden="true" className="liquid-glass-ambient-canvas" />
        <VolatileStatusOverlays />

        {/* Desktop Sidebar (hidden on mobile, visible on lg+) */}
        <DesktopSidebar onOpenAdd={() => setShowTransactionModal(true)} />

        {/* Main Content Canvas */}
        <div className="relative z-10 flex-1 min-w-0 flex flex-col min-h-[100dvh]">
          <PullToRefreshController scrollContainerRef={mainRef} />
          <main
            ref={mainRef}
            className="flex-1 w-full overflow-y-auto hide-scrollbar relative pt-[var(--safe-area-inset-top,env(safe-area-inset-top,0px))] pb-[calc(8rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] lg:pt-0 lg:pb-8"
          >
            <div className="w-full max-w-7xl mx-auto">
              {children}
            </div>
          </main>
        </div>

        <InstallPrompt />
        <BottomNav onOpenAdd={() => setShowTransactionModal(true)} />
        <GlobalModalsHost />
        <div
          id="app-privacy-blur"
          aria-hidden="true"
          style={{ display: "none" }}
          className="fixed inset-0 z-[10000] bg-background/80 backdrop-blur-2xl pointer-events-none"
        />
      </div>
    </AuthGate>
  );
}
