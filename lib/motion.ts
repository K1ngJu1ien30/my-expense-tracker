export const IOS_EASE = [0.32, 0.72, 0, 1] as const;

export const BACKDROP_TRANSITION = {
  duration: 0.18,
  ease: "easeOut" as const,
};

export const SHEET_ENTER_TRANSITION = {
  duration: 0.28,
  ease: IOS_EASE,
};

export const SHEET_EXIT_TRANSITION = {
  duration: 0.2,
  ease: IOS_EASE,
};

export const SHEET_VARIANTS = {
  initial: { opacity: 0, y: 36 },
  animate: {
    opacity: 1,
    y: 0,
    transition: SHEET_ENTER_TRANSITION,
  },
  exit: {
    opacity: 0,
    y: 28,
    transition: SHEET_EXIT_TRANSITION,
  },
};

export const DIALOG_VARIANTS = {
  initial: { opacity: 0, y: 18, scale: 0.98 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: SHEET_ENTER_TRANSITION,
  },
  exit: {
    opacity: 0,
    y: 14,
    scale: 0.98,
    transition: SHEET_EXIT_TRANSITION,
  },
};
