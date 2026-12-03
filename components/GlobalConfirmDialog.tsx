"use client";

import { motion, AnimatePresence } from "framer-motion";
import { useUIActions, useUIStatus } from "@/lib/context";
import { useBackButtonDismiss } from "@/lib/modalBackStack";

/**
 * Global security/delete confirmation modal subscribing only to
 * `confirmState` and `closeConfirm`.
 */
export default function GlobalConfirmDialog() {
  const { confirmState } = useUIStatus();
  const { closeConfirm } = useUIActions();

  useBackButtonDismiss(confirmState.isOpen, closeConfirm);

  return (
    <AnimatePresence>
      {confirmState.isOpen && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeConfirm}
            aria-hidden="true"
            className="absolute inset-0 bg-black/40 backdrop-blur-md"
          />
          <motion.div
            initial={{ y: 20, opacity: 0, scale: 0.95 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 20, opacity: 0, scale: 0.95 }}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            aria-describedby="confirm-message"
            className="bg-card w-full max-w-sm rounded-[2rem] shadow-heavy z-10 overflow-hidden p-6 space-y-4 border border-border/50"
          >
            <div>
              <h3 id="confirm-title" className="font-bold text-lg text-foreground leading-tight">
                {confirmState.title}
              </h3>
              <p id="confirm-message" className="text-sm text-muted-foreground font-medium mt-1.5">
                {confirmState.message}
              </p>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={closeConfirm}
                className="flex-1 py-3 bg-muted rounded-xl font-bold text-sm text-foreground hover:bg-border transition-colors outline-none focus:ring-2 focus:ring-border"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmState.onConfirm();
                  closeConfirm();
                }}
                className="flex-1 py-3 bg-red-500 hover:bg-red-600 text-white rounded-xl font-bold text-sm active:scale-95 transition-all outline-none focus:ring-2 focus:ring-red-500/50 shadow-sm"
              >
                Delete
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
