"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { motion, Reorder, useDragControls } from "framer-motion";
import { X, GripVertical, Trash2, Plus } from "lucide-react";
import { getCategoryColor, cn } from "@/lib/utils";
import { NativeHaptics } from "@/lib/haptics";
import { useBackButtonDismiss } from "@/lib/modalBackStack";
import { BACKDROP_TRANSITION, DIALOG_VARIANTS } from "@/lib/motion";

function DraggableCategoryRow({
  cat,
  onDelete,
}: {
  cat: string;
  onDelete: (cat: string) => void;
}) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      value={cat}
      dragListener={false}
      dragControls={dragControls}
      className="flex justify-between items-center bg-card glass-surface shadow-sm py-2 px-2.5 rounded-xl border border-border/80 touch-pan-y"
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          aria-label={`Drag to reorder ${cat}`}
          onPointerDown={(e) => {
            e.preventDefault();
            NativeHaptics.lightTick();
            dragControls.start(e);
          }}
          style={{ touchAction: "none" }}
          className="w-9 h-9 -ml-1 flex items-center justify-center shrink-0 rounded-lg cursor-grab active:cursor-grabbing touch-none text-muted-foreground/60 hover:text-foreground hover:bg-muted/60 transition-colors"
        >
          <GripVertical className="w-4 h-4" aria-hidden="true" />
        </button>
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: getCategoryColor(cat) }}
        />
        <span className="font-medium text-sm text-foreground truncate">{cat}</span>
      </div>
      <button
        type="button"
        aria-label={`Delete category ${cat}`}
        onClick={() => {
          NativeHaptics.lightTick();
          onDelete(cat);
        }}
        className="text-muted-foreground hover:text-red-500 transition-colors p-1.5 shrink-0"
      >
        <Trash2 className="w-4 h-4" aria-hidden="true" />
      </button>
    </Reorder.Item>
  );
}

/**
 * Drag-to-reorder category manager. State for "new category input" is local
 * because it's purely modal-scoped — no need to lift it up.
 */
export function CategoriesModal({
  categories,
  setCategories,
  addCategory,
  deleteCategory,
  accentColor,
  triggerToast,
  onClose,
}: {
  categories: string[];
  setCategories: (cats: string[]) => void;
  addCategory: (cat: string) => void;
  deleteCategory: (cat: string) => void;
  accentColor: string;
  triggerToast?: (msg: string) => void;
  onClose: () => void;
}) {
  const [newCat, setNewCat] = useState("");
  const [catError, setCatError] = useState<string | null>(null);

  useBackButtonDismiss(true, onClose);

  const submit = () => {
    setCatError(null);
    const trimmed = newCat.trim();
    if (!trimmed) {
      setCatError("Category name cannot be empty.");
      NativeHaptics.errorShake();
      if (triggerToast) triggerToast("⚠️ Category name cannot be empty.");
      return;
    }
    const isDuplicate = categories.some(
      (c) => c.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (isDuplicate) {
      setCatError(`Category "${trimmed}" already exists.`);
      NativeHaptics.errorShake();
      if (triggerToast) triggerToast(`⚠️ Category "${trimmed}" already exists.`);
      return;
    }
    addCategory(trimmed);
    NativeHaptics.successMedium();
    if (triggerToast) triggerToast(`Category "${trimmed}" added!`);
    setNewCat("");
  };

  const modalContent = (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 md:p-6">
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
        variants={DIALOG_VARIANTS}
        initial="initial"
        animate="animate"
        exit="exit"
        role="dialog"
        aria-modal="true"
        aria-labelledby="categories-title"
        className="bg-card glass-modal w-[calc(100%-24px)] max-w-md md:w-full md:max-w-lg mx-auto rounded-3xl border border-border/50 shadow-heavy z-10 overflow-hidden flex flex-col max-h-[85dvh] will-change-transform"
      >
        <div className="px-4 py-3.5 border-b border-border/40 flex justify-between items-center bg-muted/20">
          <h3 id="categories-title" className="font-bold text-foreground">Manage Categories</h3>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="p-1.5 hover:bg-muted rounded-full transition-colors"
          >
            <X className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
          </button>
        </div>

        <p className="px-4 pt-2.5 text-[10px] font-bold text-muted-foreground uppercase tracking-wider text-center">
          Drag grip handle to reorder
        </p>

        <div className="flex-1 overflow-y-auto px-3.5 py-2.5 hide-scrollbar touch-pan-y">
          <Reorder.Group axis="y" values={categories} onReorder={setCategories} className="space-y-1.5">
            {categories.map((cat) => (
              <DraggableCategoryRow key={cat} cat={cat} onDelete={deleteCategory} />
            ))}
          </Reorder.Group>
          {categories.length === 0 && (
            <p className="text-center text-sm font-medium text-muted-foreground py-4">
              No categories left!
            </p>
          )}
        </div>

        <div className="px-4 py-3 border-t border-border/40 bg-muted/20 space-y-2">
          <div className="flex gap-2">
            <input
              value={newCat}
              onChange={(e) => {
                setNewCat(e.target.value);
                if (catError) setCatError(null);
              }}
              type="text"
              placeholder="New category..."
              aria-label="New category name"
              aria-invalid={!!catError}
              className={cn(
                "flex-1 bg-card rounded-xl px-4 py-2 text-sm font-medium outline-none border transition-colors text-foreground",
                catError
                  ? "border-rose-500/80 ring-2 ring-rose-500/20 text-rose-500"
                  : "border-border"
              )}
              onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
            />
            <button
              type="button"
              aria-label="Add category"
              style={{ backgroundColor: accentColor }}
              onClick={submit}
              className="text-white p-3 rounded-xl hover:scale-[1.02] active:scale-95 transition-transform"
            >
              <Plus className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          {catError && (
            <p role="alert" className="text-xs font-bold text-rose-500 px-1 animate-in fade-in slide-in-from-top-1 duration-200">
              {catError}
            </p>
          )}
        </div>
      </motion.div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : null;
}
