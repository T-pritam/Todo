import confetti from "canvas-confetti";

const COLORS = ["#6366f1", "#22c55e", "#f59e0b", "#a855f7", "#ec4899"];

/** A small celebratory burst. No-op on the server / under reduced motion. */
export function celebrate(originY = 0.75) {
  if (typeof window === "undefined") return;
  confetti({
    particleCount: 70,
    spread: 72,
    startVelocity: 38,
    scalar: 0.9,
    ticks: 160,
    origin: { y: originY },
    colors: COLORS,
    disableForReducedMotion: true,
  });
}
