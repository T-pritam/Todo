/**
 * Decorative, non-interactive background: soft gradient blobs that drift slowly.
 * Pure CSS (transform/opacity only) so it's cheap and SSR-safe; the drift is
 * silenced under `prefers-reduced-motion` (see globals.css).
 */
export function AnimatedBackground() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      <div className="absolute inset-0 bg-gradient-to-br from-primary/[0.05] via-background to-background" />
      <div className="absolute -left-28 -top-28 h-72 w-72 animate-blob rounded-full bg-primary/30 opacity-50 blur-3xl dark:opacity-25" />
      <div className="absolute right-[-7rem] top-1/4 h-80 w-80 animate-blob rounded-full bg-violet-500/25 opacity-50 blur-3xl [animation-delay:5s] dark:opacity-20" />
      <div className="absolute bottom-[-9rem] left-1/3 h-96 w-96 animate-blob rounded-full bg-emerald-400/20 opacity-40 blur-3xl [animation-delay:10s] dark:opacity-15" />
    </div>
  );
}
