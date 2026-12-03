"use client";

import React, { useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Pin, Search, X } from "lucide-react";
import { NativeHaptics } from "@/lib/haptics";
import { computeVisibleTopItems, getAdaptiveLayoutMode } from "@/lib/smartSelector";

type AdaptiveFastSelectProps = {
  label: string;
  items: string[];
  value: string;
  onChange: (val: string) => void;
  accentColor: string;
  pinnedItems?: string[];
  onTogglePin?: (val: string) => void;
  getBadge?: (item: string) => React.ReactNode;
  getSubLabel?: (item: string) => string | undefined;
  emptyText?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
};

export function AdaptiveFastSelect({
  label,
  items,
  value,
  onChange,
  accentColor,
  pinnedItems = [],
  onTogglePin,
  getBadge,
  getSubLabel,
  emptyText = "No items available",
  searchPlaceholder = "Search...",
  disabled = false,
}: AdaptiveFastSelectProps) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [pinEditMode, setPinEditMode] = useState(false);
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const mode = getAdaptiveLayoutMode(items.length);
  const pinnedSet = useMemo(() => new Set(pinnedItems), [pinnedItems]);

  const visibleItems = useMemo(() => {
    if (mode !== "expandable") return items;
    if (!expanded) {
      return computeVisibleTopItems(items, value, 6);
    }
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return items;
    return items.filter((item) => item.toLowerCase().includes(trimmed));
  }, [mode, items, expanded, value, query]);

  const handleSelect = (item: string) => {
    if (disabled) return;
    void NativeHaptics.lightTick();
    if (pinEditMode && onTogglePin) {
      onTogglePin(item);
      return;
    }
    onChange(item);
  };

  const handleExpandToggle = () => {
    void NativeHaptics.lightTick();
    setExpanded((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => searchInputRef.current?.focus(), 40);
      } else {
        setQuery("");
      }
      return next;
    });
  };

  const handleChipKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const total = visibleItems.length;
    if (total === 0) return;

    let nextIdx: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = (idx + 1) % total;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = (idx - 1 + total) % total;
    }

    if (nextIdx !== null) {
      e.preventDefault();
      const target = chipRefs.current[nextIdx];
      target?.focus();
    }
  };

  const singleRowColsClass =
    items.length <= 1
      ? "grid-cols-1"
      : items.length === 2
      ? "grid-cols-2"
      : items.length === 3
      ? "grid-cols-3"
      : "grid-cols-4";

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
          {label}
        </label>
        <div className="flex items-center gap-2">
          {!disabled && onTogglePin && items.length > 1 && (
            <button
              type="button"
              onClick={() => {
                void NativeHaptics.lightTick();
                setPinEditMode((prev) => !prev);
              }}
              title={pinEditMode ? "Done pinning" : "Pin favorites to top"}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                pinEditMode
                  ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                  : "text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
              }`}
            >
              <Pin className="w-2.5 h-2.5" />
              {pinEditMode ? "Tap to pin (Done)" : "Pin"}
            </button>
          )}
          {mode === "expandable" && (
            <button
              type="button"
              onClick={handleExpandToggle}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors"
            >
              {expanded ? (
                <>
                  Top 6 <ChevronUp className="w-3 h-3" />
                </>
              ) : (
                <>
                  All ({items.length}) <ChevronDown className="w-3 h-3" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 px-3 py-2.5 text-xs text-zinc-400">
          {emptyText}
        </div>
      ) : (
        <div className="space-y-2">
          {mode === "expandable" && expanded && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && visibleItems.length > 0) {
                    e.preventDefault();
                    onChange(visibleItems[0]);
                    setExpanded(false);
                    setQuery("");
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setExpanded(false);
                    setQuery("");
                  }
                }}
                placeholder={searchPlaceholder}
                className="w-full rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 pl-8 pr-8 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          <div
            role="radiogroup"
            aria-label={label}
            className={
              mode === "single-row"
                ? `grid ${singleRowColsClass} gap-1.5`
                : "flex flex-wrap gap-1.5"
            }
          >
            {visibleItems.map((item, idx) => {
              const isSelected = value === item;
              const isPinned = pinnedSet.has(item);
              const badge = getBadge?.(item);
              const subLabel = getSubLabel?.(item);

              return (
                <button
                  key={item}
                  ref={(el) => {
                    chipRefs.current[idx] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={disabled}
                  onClick={() => handleSelect(item)}
                  onContextMenu={(e) => {
                    if (disabled || !onTogglePin) return;
                    e.preventDefault();
                    void NativeHaptics.lightTick();
                    onTogglePin(item);
                  }}
                  onKeyDown={(e) => handleChipKeyDown(e, idx)}
                  style={
                    isSelected
                      ? { backgroundColor: accentColor, borderColor: accentColor }
                      : undefined
                  }
                  className={`group relative inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-all duration-150 min-w-0 ${
                    disabled ? "opacity-60 cursor-not-allowed" : "active:scale-[0.97]"
                  } ${
                    mode === "single-row" ? "px-2.5 py-2.5" : "px-3 py-2"
                  } ${
                    isSelected
                      ? "text-white shadow-sm"
                      : pinEditMode
                      ? "bg-amber-500/5 border-amber-500/30 text-zinc-800 dark:text-zinc-200 hover:bg-amber-500/10"
                      : "bg-zinc-100/80 dark:bg-zinc-900/90 border-zinc-200/80 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                  }`}
                >
                  {isPinned && (
                    <Pin
                      className={`w-2.5 h-2.5 shrink-0 ${
                        isSelected
                          ? "text-white/90"
                          : "text-amber-500 dark:text-amber-400"
                      }`}
                    />
                  )}
                  <span className="truncate">{item}</span>
                  {badge && <span className="shrink-0">{badge}</span>}
                  {subLabel && (
                    <span
                      className={`text-[10px] font-medium shrink-0 ${
                        isSelected ? "text-white/80" : "text-zinc-400 dark:text-zinc-500"
                      }`}
                    >
                      {subLabel}
                    </span>
                  )}
                </button>
              );
            })}

            {mode === "expandable" && !expanded && (
              <button
                type="button"
                onClick={handleExpandToggle}
                className="inline-flex items-center gap-1 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 px-3 py-2 text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors active:scale-[0.97]"
              >
                <span>All ({items.length})</span>
                <ChevronDown className="w-3 h-3" />
              </button>
            )}
          </div>

          {mode === "expandable" && expanded && visibleItems.length === 0 && (
            <p className="text-xs text-zinc-400 px-1 py-1">
              No matches for &ldquo;{query}&rdquo;
            </p>
          )}
        </div>
      )}
    </div>
  );
}
