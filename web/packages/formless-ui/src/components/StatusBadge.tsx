import type { ReactNode } from "react";

export type StatusTone = "ok" | "warn" | "error" | "info" | "neutral";

export interface StatusBadgeProps {
  tone?: StatusTone;
  pulse?: boolean;
  children: ReactNode;
  className?: string;
}

const TONE_STYLES: Record<StatusTone, { bg: string; dot: string }> = {
  ok: {
    bg: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15",
    dot: "bg-emerald-500",
  },
  warn: {
    bg: "bg-amber-50 text-amber-700 ring-1 ring-amber-600/15",
    dot: "bg-amber-500",
  },
  error: {
    bg: "bg-rose-50 text-rose-700 ring-1 ring-rose-600/15",
    dot: "bg-rose-500",
  },
  info: {
    bg: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15",
    dot: "bg-indigo-500",
  },
  neutral: {
    bg: "bg-slate-100 text-slate-700 ring-1 ring-slate-600/10",
    dot: "bg-slate-400",
  },
};

export function StatusBadge({
  tone = "neutral",
  pulse = false,
  children,
  className = "",
}: StatusBadgeProps) {
  const style = TONE_STYLES[tone];
  return (
    <span
      className={[
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        style.bg,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span className="relative flex h-1.5 w-1.5">
        {pulse && (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${style.dot}`}
          />
        )}
        <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${style.dot}`} />
      </span>
      {children}
    </span>
  );
}
