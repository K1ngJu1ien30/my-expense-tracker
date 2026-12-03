"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

type ModalBackEntry = {
  id: symbol;
  onClose: () => void;
};

const modalBackStack: ModalBackEntry[] = [];
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => listener());
}

/**
 * Subscribe to modal stack changes (push/pop/remove).
 */
export function subscribeModalStack(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Current number of open modals/drawers registered on the back stack.
 */
export function getOpenModalCount(): number {
  return modalBackStack.length;
}

/**
 * Returns true whenever at least one modal/drawer is open on the stack.
 */
export function useHasOpenModal(): boolean {
  return useSyncExternalStore(
    subscribeModalStack,
    () => modalBackStack.length > 0,
    () => false
  );
}

/**
 * Registers a modal/drawer close callback on the LIFO back-button stack.
 * Returns an unregister cleanup function.
 */
export function registerModalBackHandler(onClose: () => void): () => void {
  const id = Symbol("modal-back-handler");
  modalBackStack.push({ id, onClose });
  notifyListeners();
  return () => {
    const idx = modalBackStack.findIndex((entry) => entry.id === id);
    if (idx !== -1) {
      modalBackStack.splice(idx, 1);
      notifyListeners();
    }
  };
}

/**
 * Pops and invokes the topmost open modal/drawer close handler.
 * Returns `true` if a modal was dismissed, `false` if the stack was empty.
 */
export function dismissTopModal(): boolean {
  const top = modalBackStack.pop();
  if (!top) return false;
  notifyListeners();
  top.onClose();
  return true;
}

/**
 * Registers `onClose` while `isOpen` is true so Capacitor's Android hardware
 * Back button closes the topmost modal/drawer before navigating back.
 */
export function useBackButtonDismiss(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    return registerModalBackHandler(() => {
      onCloseRef.current();
    });
  }, [isOpen]);
}
