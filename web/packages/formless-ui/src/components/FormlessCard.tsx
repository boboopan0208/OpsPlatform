import type { ReactNode } from "react";

export interface FormlessCardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  headerRight?: ReactNode;
  children: ReactNode;
  className?: string;
  interactive?: boolean;
}

/**
 * FormlessCard embodies OpsPlatform's BMC-inspired reading-first surface:
 * borderless elevated canvas, subtle shadow separation, zero heavy legacy ERP grid borders.
 */
export function FormlessCard({
  title,
  subtitle,
  headerRight,
  children,
  className = "",
  interactive = false,
}: FormlessCardProps) {
  return (
    <section
      className={[
        "rounded-2xl bg-white/95 p-5 shadow-[0_1px_3px_rgba(15,23,42,0.05),0_8px_24px_rgba(15,23,42,0.04)]",
        "ring-1 ring-slate-900/[0.04] transition-all duration-200",
        interactive ? "hover:shadow-[0_4px_16px_rgba(15,23,42,0.08)] hover:-translate-y-[1px]" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {(title || subtitle || headerRight) && (
        <header className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-500 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
          {headerRight && <div className="shrink-0">{headerRight}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
