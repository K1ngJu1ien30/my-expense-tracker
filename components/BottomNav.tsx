"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import dynamic from "next/dynamic";
import { Home, PieChart, User, Plus, LayoutGrid } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuthPrefs } from "@/lib/context";
import { NativeHaptics } from "@/lib/haptics";
import { useHasOpenModal } from "@/lib/modalBackStack";

const QuickTemplatesSheet = dynamic(() => import("./QuickTemplatesSheet"), { ssr: false });

/** How long (ms) the FAB must be held before the quick-templates sheet opens. */
const LONG_PRESS_MS = 450;

const NON_KEYBOARD_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "range",
  "color",
  "file",
]);

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return !target.readOnly && !target.disabled;
  if (target instanceof HTMLInputElement) {
    if (target.readOnly || target.disabled) return false;
    return !NON_KEYBOARD_INPUT_TYPES.has((target.type || "text").toLowerCase());
  }
  return false;
}

function useIsKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let baselineHeight = window.visualViewport?.height ?? window.innerHeight;
    let blurTimer: ReturnType<typeof setTimeout> | null = null;

    const clearBlurTimer = () => {
      if (blurTimer) {
        clearTimeout(blurTimer);
        blurTimer = null;
      }
    };

    const handleViewportResize = () => {
      const vv = window.visualViewport;
      const currentHeight = vv ? vv.height : window.innerHeight;
      if (currentHeight > baselineHeight) {
        baselineHeight = currentHeight;
      }
      const heightDrop = baselineHeight - currentHeight;
      if (heightDrop > 140) {
        clearBlurTimer();
        setKeyboardOpen(true);
      } else if (heightDrop < 80 && !isEditableKeyboardTarget(document.activeElement)) {
        setKeyboardOpen(false);
      }
    };

    const handleOrientationChange = () => {
      setTimeout(() => {
        baselineHeight = window.visualViewport?.height ?? window.innerHeight;
        setKeyboardOpen(false);
      }, 200);
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (window.innerWidth >= 1024) return;
      if (isEditableKeyboardTarget(e.target)) {
        clearBlurTimer();
        setKeyboardOpen(true);
      }
    };

    const handleFocusOut = () => {
      if (window.innerWidth >= 1024) return;
      clearBlurTimer();
      blurTimer = setTimeout(() => {
        const vv = window.visualViewport;
        const currentHeight = vv ? vv.height : window.innerHeight;
        const stillShrunk = baselineHeight - currentHeight > 140;
        if (!stillShrunk && !isEditableKeyboardTarget(document.activeElement)) {
          setKeyboardOpen(false);
        }
      }, 120);
    };

    window.visualViewport?.addEventListener("resize", handleViewportResize);
    window.addEventListener("orientationchange", handleOrientationChange);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("focusout", handleFocusOut);

    return () => {
      clearBlurTimer();
      window.visualViewport?.removeEventListener("resize", handleViewportResize);
      window.removeEventListener("orientationchange", handleOrientationChange);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("focusout", handleFocusOut);
    };
  }, []);

  return keyboardOpen;
}

export default function BottomNav({ onOpenAdd }: { onOpenAdd: () => void }) {
  const pathname = usePathname();
  const { accentColor } = useAuthPrefs();
  const activeColor = accentColor || "#3b82f6";
  const hasOpenModal = useHasOpenModal();
  const isKeyboardOpen = useIsKeyboardOpen();

  const isHome = pathname === "/";
  const isStats = pathname.startsWith("/analytics");
  const isHub =
    pathname.startsWith("/hub") ||
    pathname.startsWith("/vault") ||
    pathname.startsWith("/goals");
  const isProfile = pathname.startsWith("/profile");

  // ─── Long-press detection for the + FAB ────────────────────────────────
  // We start a timer on pointerdown; if it elapses without a pointerup, we
  // open the quick-templates sheet. Any tap shorter than the threshold falls
  // through to the existing `onOpenAdd` handler (full modal).
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);
  const pointerActiveRef = useRef(false);
  const [showQuickSheet, setShowQuickSheet] = useState(false);

  const clearPressTimer = useCallback(() => {
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearPressTimer(), [clearPressTimer]);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    pointerActiveRef.current = true;
    longPressFiredRef.current = false;
    clearPressTimer();
    pressTimerRef.current = setTimeout(() => {
      longPressFiredRef.current = true;
      pointerActiveRef.current = false;
      NativeHaptics.successMedium();
      setShowQuickSheet(true);
    }, LONG_PRESS_MS);
  }, [clearPressTimer]);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !pointerActiveRef.current) return;
    pointerActiveRef.current = false;
    clearPressTimer();
    if (!longPressFiredRef.current) {
      onOpenAdd();
      NativeHaptics.lightTick();
    }
  }, [clearPressTimer, onOpenAdd]);

  const handlePointerCancel = useCallback(() => {
    pointerActiveRef.current = false;
    clearPressTimer();
  }, [clearPressTimer]);

  const hideNav = hasOpenModal || isKeyboardOpen || showQuickSheet;

  return (
    <>
      {!hideNav && (
        <nav
          aria-label="Primary"
          style={{
            bottom: "calc(12px + var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)))",
          }}
          className="lg:hidden fixed left-3 right-3 sm:left-4 sm:right-4 mx-auto max-w-md z-30 rounded-full liquid-glass-dock glass-chrome min-h-[68px] px-3 py-2 flex items-center justify-between gap-1"
        >
        {(
          [
            { href: "/", label: "Home", icon: Home, active: isHome },
            { href: "/analytics", label: "Stats", icon: PieChart, active: isStats },
          ] as const
        ).map(({ href, label, icon: Icon, active }) => (
          <Link
            key={href}
            href={href}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            onClick={() => NativeHaptics.lightTick()}
            style={active ? { color: activeColor } : undefined}
            className={cn(
              "relative z-0 flex-1 flex flex-col items-center justify-center gap-1 py-2 px-2 rounded-full transition-colors select-none",
              !active && "text-muted-foreground hover:text-foreground"
            )}
          >
            {active && (
              <motion.span
                layoutId="bottom-nav-active-pill"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-full -z-10 liquid-glass-active-pill glass-pill"
              />
            )}
            <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.5 : 2} aria-hidden="true" />
            <span className={cn("text-[11px] leading-none", active ? "font-bold" : "font-medium")}>
              {label}
            </span>
          </Link>
        ))}

        <button
          type="button"
          aria-label="Add transaction — hold for quick templates"
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerCancel}
          onPointerCancel={handlePointerCancel}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            backgroundColor: activeColor,
            boxShadow: `0 8px 22px -2px ${activeColor}66, inset 0 1.5px 0 rgba(255,255,255,0.45)`,
          }}
          className="w-[52px] h-[52px] mx-1 rounded-full text-white flex items-center justify-center shrink-0 hover:scale-105 active:scale-95 transition-transform select-none touch-none border border-white/30"
        >
          <Plus className="w-6 h-6" strokeWidth={2.75} aria-hidden="true" />
        </button>

        {(
          [
            { href: "/hub", label: "Hub", icon: LayoutGrid, active: isHub },
            { href: "/profile", label: "Profile", icon: User, active: isProfile },
          ] as const
        ).map(({ href, label, icon: Icon, active }) => (
          <Link
            key={href}
            href={href}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            onClick={() => NativeHaptics.lightTick()}
            style={active ? { color: activeColor } : undefined}
            className={cn(
              "relative z-0 flex-1 flex flex-col items-center justify-center gap-1 py-2 px-2 rounded-full transition-colors select-none",
              !active && "text-muted-foreground hover:text-foreground"
            )}
          >
            {active && (
              <motion.span
                layoutId="bottom-nav-active-pill"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-full -z-10 liquid-glass-active-pill glass-pill"
              />
            )}
            <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.5 : 2} aria-hidden="true" />
            <span className={cn("text-[11px] leading-none", active ? "font-bold" : "font-medium")}>
              {label}
            </span>
          </Link>
        ))}
        </nav>
      )}

      {/*
        Quick Templates sheet.
        Long-press the + FAB to open. Templates are derived on-demand from
        the last 30 days of expenses (in `lib/quickTemplates.ts`). Each
        button is one-tap — no further confirmation, but a full-modal
        option is always available at the bottom.
      */}
      <AnimatePresence>
        {showQuickSheet && (
          <QuickTemplatesSheet
            onClose={() => setShowQuickSheet(false)}
            onOpenAdd={onOpenAdd}
          />
        )}
      </AnimatePresence>
    </>
  );
}
