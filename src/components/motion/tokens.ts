/** Shared motion timing so every animation in the app feels consistent. */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export const DURATION = {
  fast: 0.15,
  base: 0.22,
  slow: 0.4,
  countUp: 0.9,
} as const;

export const SPRING = { type: "spring", stiffness: 420, damping: 32, mass: 0.8 } as const;
