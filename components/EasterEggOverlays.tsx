"use client";

import { motion, AnimatePresence } from "framer-motion";
import { useUIStatus } from "@/lib/context";

/**
 * Isolated leaf overlay subscribing only to volatile Easter-egg flags
 * (`whaleAlert`, `penguinAlert`, `dragonAlert`, `phoenixAlert`, `sharkUndo`)
 * so animations never trigger provider or page re-renders.
 */
export default function EasterEggOverlays() {
  const { whaleAlert, penguinAlert, dragonAlert, phoenixAlert, sharkUndo } = useUIStatus();

  return (
    <>
      {/* Whale Alert Overlay */}
      <AnimatePresence>
        {whaleAlert && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            aria-hidden="true"
            className="fixed inset-0 z-[500] flex items-center justify-center bg-black/60 backdrop-blur-sm pointer-events-none"
          >
            <motion.div
              initial={{ scale: 0.3, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 1.5, opacity: 0 }}
              transition={{ type: "spring", damping: 12 }}
              className="text-center"
            >
              <span className="text-[120px] block">🐋</span>
              <p className="text-white font-black text-xl mt-2 tracking-wide">WHALE ALERT</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Penguin Alert — late-night snack detector */}
      <AnimatePresence>
        {penguinAlert && (
          <motion.div
            initial={{ opacity: 0, y: -30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -30 }}
            transition={{ type: "spring", damping: 20 }}
            aria-hidden="true"
            className="fixed top-20 left-0 right-0 z-[500] flex justify-center pointer-events-none"
          >
            <div className="bg-card/95 backdrop-blur-xl border border-border/50 rounded-2xl px-5 py-3 shadow-heavy flex items-center gap-3">
              <span className="text-3xl">🐧</span>
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-sky-500">
                  Late-Night Snack
                </p>
                <p className="text-xs font-bold text-foreground">Detected. Sweet dreams.</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dragon Alert — fires when a savings goal is completed */}
      <AnimatePresence>
        {dragonAlert && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            aria-hidden="true"
            className="fixed inset-0 z-[500] flex items-center justify-center pointer-events-none"
            style={{ background: "radial-gradient(ellipse at center, rgba(251,191,36,0.25) 0%, rgba(0,0,0,0.7) 70%)" }}
          >
            <motion.div
              initial={{ scale: 0.3, rotate: -12, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              exit={{ scale: 1.5, rotate: 8, opacity: 0 }}
              transition={{ type: "spring", damping: 14 }}
              className="text-center"
            >
              <span className="text-[140px] block drop-shadow-[0_0_30px_rgba(251,191,36,0.8)]">🐉</span>
              <p className="text-amber-400 font-black text-2xl mt-2 tracking-[0.2em] drop-shadow-[0_0_12px_rgba(251,191,36,0.6)]">
                GOAL CONQUERED
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Phoenix Alert — fires when an item is restored via shake-to-undo */}
      <AnimatePresence>
        {phoenixAlert && (
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.6 }}
            animate={{ opacity: 1, y: -120, scale: 1.1 }}
            exit={{ opacity: 0, y: -180, scale: 1.3 }}
            transition={{ duration: 1.8, ease: "easeOut" }}
            aria-hidden="true"
            className="fixed left-1/2 top-2/3 -translate-x-1/2 z-[500] pointer-events-none"
          >
            <span className="text-[100px] block drop-shadow-[0_0_20px_rgba(239,68,68,0.6)]">🔥</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Shark Undo Animation */}
      <AnimatePresence>
        {sharkUndo && (
          <motion.div
            initial={{ x: "-100%", opacity: 0 }}
            animate={{ x: "120%", opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.2, ease: "easeInOut" }}
            className="fixed top-1/2 -mt-16 left-0 z-[500] pointer-events-none"
          >
            <span className="text-[100px] block">🦈</span>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
