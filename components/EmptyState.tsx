export function EmptyState({
  title,
  description,
  icon,
}: {
  title: string;
  description?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed py-16 text-center">
      <div className="mb-4 animate-float text-primary/70">
        {icon ?? <DefaultIllustration />}
      </div>
      <h3 className="text-lg font-semibold">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          {description}
        </p>
      )}
    </div>
  );
}

function DefaultIllustration() {
  return (
    <svg
      width="96"
      height="96"
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
    >
      <rect
        x="18"
        y="14"
        width="60"
        height="68"
        rx="8"
        className="fill-primary/10 stroke-primary/30"
        strokeWidth="2"
      />
      <path
        d="M30 34h36M30 48h36M30 62h22"
        className="stroke-primary/40"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="70" cy="70" r="16" className="fill-emerald-500/15 stroke-emerald-500" strokeWidth="2" />
      <path
        d="M63 70l5 5 9-10"
        className="stroke-emerald-500"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
