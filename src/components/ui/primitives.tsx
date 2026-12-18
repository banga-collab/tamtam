import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Card({ className, ...p }: ComponentProps<"section">) {
  return <section className={cn("rounded-[var(--radius-card)] border border-line bg-surface shadow-card", className)} {...p} />;
}

export function CardHeader({ title, hint, action, className }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-3 px-5 pb-3 pt-4", className)}>
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold tracking-[-0.005em] text-ink">{title}</h2>
        {hint && <p className="mt-0.5 text-[13.5px] text-muted">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-ink">{title}</h1>
        {description && <p className="mt-1 text-[15px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

type Tone = "neutral" | "ok" | "warn" | "bad" | "accent";
const toneCls: Record<Tone, string> = {
  neutral: "bg-subtle text-ink-2",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  accent: "bg-accent-soft text-accent-ink",
};

export function Badge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex h-5 items-center gap-1 whitespace-nowrap rounded px-1.5 text-[13px] font-medium", toneCls[tone], className)}>
      {children}
    </span>
  );
}

type BtnVariant = "primary" | "secondary" | "ghost" | "danger";
const btn: Record<BtnVariant, string> = {
  primary: "bg-accent text-white hover:bg-accent-hover shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]",
  secondary: "border border-line bg-surface text-ink hover:border-line-strong hover:bg-subtle/60",
  ghost: "text-ink-2 hover:bg-subtle",
  danger: "text-bad hover:bg-bad-soft",
};

export function buttonCls(variant: BtnVariant = "secondary", size: "sm" | "md" = "md") {
  return cn(
    "inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
    size === "md" ? "h-11 px-4 text-[15px]" : "h-9 px-3 text-[14px]",
    btn[variant],
  );
}

export function Button({ variant, size, className, ...p }: ComponentProps<"button"> & { variant?: BtnVariant; size?: "sm" | "md" }) {
  return <button className={cn(buttonCls(variant, size), className)} {...p} />;
}

export function LinkButton({ variant, size, className, ...p }: ComponentProps<typeof Link> & { variant?: BtnVariant; size?: "sm" | "md" }) {
  return <Link className={cn(buttonCls(variant, size), className)} {...p} />;
}

/** Segmented control made of links — filters live in the URL, so they are shareable and server-rendered. */
export function Segmented({ items, active }: { items: { key: string; label: string; href: string }[]; active: string }) {
  return (
    <div className="inline-flex h-12 max-w-full items-center overflow-x-auto rounded-lg border border-line bg-surface p-1" role="tablist">
      {items.map((i) => (
        <Link
          key={i.key}
          href={i.href}
          role="tab"
          aria-selected={i.key === active}
          scroll={false}
          className={cn(
            "flex h-full items-center whitespace-nowrap rounded-md px-3.5 text-[14px] transition-colors",
            i.key === active ? "bg-ink text-canvas" : "text-ink-2 hover:text-ink",
          )}
        >
          {i.label}
        </Link>
      ))}
    </div>
  );
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <div className="text-[15px] font-medium text-ink">{title}</div>
      {text && <p className="mt-1 max-w-sm text-[14px] text-muted">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "ok" | "bad" | "warn" }) {
  return (
    <div className="min-w-0">
      <div className="text-[13.5px] text-muted">{label}</div>
      <div className={cn("num mt-1 text-[20px] font-semibold tracking-[-0.02em]", tone === "bad" && "text-bad", tone === "ok" && "text-ok", tone === "warn" && "text-warn")}>
        {value}
      </div>
      {sub && <div className="mt-0.5 text-[13.5px] text-muted">{sub}</div>}
    </div>
  );
}

export const th = "h-9 px-2.5 xl:px-4 text-left text-[13px] font-medium uppercase tracking-[0.04em] text-muted first:pl-5 last:pr-5";
export const td = "h-14 px-2.5 xl:px-4 text-[15px] first:pl-5 last:pr-5";
