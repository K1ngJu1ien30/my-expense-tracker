"use client";

import React, { useMemo, useRef, useState } from "react";
import { ArrowLeftRight, ChevronDown, Pin, Search, X } from "lucide-react";
import { NativeHaptics } from "@/lib/haptics";

type TransferAccountPairProps = {
  accounts: string[];
  fromAccount: string;
  toAccount: string;
  onSelectFrom: (acc: string) => void;
  onSelectTo: (acc: string) => void;
  onSwap: () => void;
  accentColor: string;
  pinnedAccounts: string[];
  onTogglePinAccount: (acc: string) => void;
  getLeading?: (acc: string) => React.ReactNode;
  disabled?: boolean;
};

export function TransferAccountPair({
  accounts,
  fromAccount,
  toAccount,
  onSelectFrom,
  onSelectTo,
  onSwap,
  accentColor,
  pinnedAccounts,
  onTogglePinAccount,
  getLeading,
  disabled = false,
}: TransferAccountPairProps) {
  const [activeSide, setActiveSide] = useState<"from" | "to" | null>(null);
  const [query, setQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const pinnedSet = useMemo(() => new Set(pinnedAccounts), [pinnedAccounts]);

  const filteredAccounts = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return accounts;
    return accounts.filter((a) => a.toLowerCase().includes(trimmed));
  }, [accounts, query]);

  const toggleSide = (side: "from" | "to") => {
    if (disabled) return;
    void NativeHaptics.lightTick();
    setActiveSide((prev) => {
      const next = prev === side ? null : side;
      setQuery("");
      return next;
    });
  };

  const handlePick = (acc: string) => {
    void NativeHaptics.lightTick();
    if (activeSide === "from") onSelectFrom(acc);
    else if (activeSide === "to") onSelectTo(acc);
    setActiveSide(null);
    setQuery("");
  };

  const selectedValue = activeSide === "from" ? fromAccount : toAccount;

  return (
    <div className="space-y-2.5">
      <div className="flex items-stretch gap-2">
        {/* From Card */}
        <button
          type="button"
          disabled={disabled}
          onClick={() => toggleSide("from")}
          aria-expanded={activeSide === "from"}
          style={
            activeSide === "from"
              ? { borderColor: accentColor, boxShadow: `0 0 0 2px ${accentColor}26` }
              : undefined
          }
          className={`flex-1 min-w-0 text-left rounded-2xl border px-3 py-2.5 transition-all bg-slate-100/90 dark:bg-zinc-900/80 border-slate-200/80 dark:border-zinc-800 ${
            disabled ? "opacity-60 cursor-not-allowed" : "active:scale-[0.98]"
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block">
            From
          </span>
          <div className="flex items-center justify-between gap-1.5 mt-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {fromAccount && getLeading?.(fromAccount)}
              <span className="text-xs font-bold text-slate-900 dark:text-zinc-100 truncate">
                {fromAccount || "Select"}
              </span>
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${
                activeSide === "from" ? "rotate-180" : ""
              }`}
            />
          </div>
        </button>

        {/* 1-tap Swap */}
        <button
          type="button"
          disabled={disabled || accounts.length < 2}
          onClick={() => {
            void NativeHaptics.lightTick();
            onSwap();
          }}
          aria-label="Swap source and destination accounts"
          title="Swap accounts"
          className={`self-center w-9 h-9 rounded-full border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 flex items-center justify-center shrink-0 shadow-sm transition-transform ${
            disabled || accounts.length < 2
              ? "opacity-40 cursor-not-allowed"
              : "hover:scale-105 active:scale-95"
          }`}
        >
          <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        {/* To Card */}
        <button
          type="button"
          disabled={disabled}
          onClick={() => toggleSide("to")}
          aria-expanded={activeSide === "to"}
          style={
            activeSide === "to"
              ? { borderColor: accentColor, boxShadow: `0 0 0 2px ${accentColor}26` }
              : undefined
          }
          className={`flex-1 min-w-0 text-left rounded-2xl border px-3 py-2.5 transition-all bg-slate-100/90 dark:bg-zinc-900/80 border-slate-200/80 dark:border-zinc-800 ${
            disabled ? "opacity-60 cursor-not-allowed" : "active:scale-[0.98]"
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block">
            To
          </span>
          <div className="flex items-center justify-between gap-1.5 mt-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {toAccount && getLeading?.(toAccount)}
              <span className="text-xs font-bold text-slate-900 dark:text-zinc-100 truncate">
                {toAccount || "Select"}
              </span>
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${
                activeSide === "to" ? "rotate-180" : ""
              }`}
            />
          </div>
        </button>
      </div>

      {/* Inline Picker */}
      {activeSide && (
        <div className="rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-900/60 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 px-1">
              Select {activeSide === "from" ? "Source" : "Destination"} Account
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveSide(null);
                setQuery("");
              }}
              className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 px-1"
            >
              Close
            </button>
          </div>

          {accounts.length >= 6 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && filteredAccounts.length > 0) {
                    e.preventDefault();
                    handlePick(filteredAccounts[0]);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setActiveSide(null);
                    setQuery("");
                  }
                }}
                placeholder="Search accounts..."
                className="w-full rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-700/70 pl-8 pr-8 py-2 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 outline-none focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-zinc-500 dark:hover:text-zinc-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-44 overflow-y-auto hide-scrollbar">
            {filteredAccounts.map((acc) => {
              const isSelected = selectedValue === acc;
              const isPinned = pinnedSet.has(acc);
              return (
                <button
                  key={acc}
                  type="button"
                  onClick={() => handlePick(acc)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    void NativeHaptics.lightTick();
                    onTogglePinAccount(acc);
                  }}
                  style={
                    isSelected
                      ? { backgroundColor: accentColor, borderColor: accentColor }
                      : undefined
                  }
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-all min-w-0 active:scale-[0.97] ${
                    isSelected
                      ? "text-white shadow-sm"
                      : "bg-slate-100 text-slate-700 border-slate-200/80 hover:bg-slate-200/70 dark:bg-zinc-800/80 dark:text-zinc-200 dark:border-zinc-700/60 dark:hover:bg-zinc-700/80"
                  }`}
                >
                  {isPinned && (
                    <Pin
                      className={`w-2.5 h-2.5 shrink-0 ${
                        isSelected ? "text-white/90" : "text-amber-500 dark:text-amber-400"
                      }`}
                    />
                  )}
                  {getLeading?.(acc)}
                  <span className="truncate">{acc}</span>
                </button>
              );
            })}
          </div>
          {filteredAccounts.length === 0 && (
            <p className="text-xs text-slate-400 dark:text-zinc-500 px-1 py-1">
              No matches for &ldquo;{query}&rdquo;
            </p>
          )}
        </div>
      )}

      {accounts.length < 2 ? (
        <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-3 py-1.5 rounded-xl text-center">
          ⚠️ Transfers require at least two accounts.
        </p>
      ) : fromAccount && toAccount && fromAccount === toAccount ? (
        <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-3 py-1.5 rounded-xl text-center">
          ⚠️ Source and destination accounts cannot be the same.
        </p>
      ) : null}
    </div>
  );
}
