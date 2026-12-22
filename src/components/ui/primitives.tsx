import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Card({ className, ...p }: ComponentProps<"section">) {
  return <section className={cn("rounded-[var(--radius-card)] bg-surface shadow-card", className)} {...p} />;
}

export function CardHeader({ title, hint, action, className }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-3 px-5 pb-3 pt-4", className)}>
      <div className="min-w-0">
        <h2 className="text-[17px] font-semibold leading-snug tracking-[-0.01em] text-ink">{title}</h2>
        {hint && <p className="mt-0.5 text-[14px] leading-snug text-muted">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="font-[family-name:var(--font-display)] text-[30px] font-semibold leading-[1.05] tracking-[-0.03em] text-ink md:text-[36px]">{title}</h1>
        {description && <p className="mt-1.5 text-[16px] leading-snug text-muted">{description}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

type Tone = "neutral" | "ok" | "warn" | "bad" | "accent";
const toneCls: Record<Tone, string> = {
  neutral: "bg-fill text-ink-2",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  accent: "bg-accent-soft text-accent-ink",
};

export function Badge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[13px] font-semibold", toneCls[tone], className)}>
      {children}
    </span>
  );
}

type BtnVariant = "primary" | "secondary" | "ghost" | "danger";
const btn: Record<BtnVariant, string> = {
  // Prominent: the most likely action of a view. One per view.
  primary: "bg-night text-white hover:bg-night-hover active:bg-night-hover",
  // Standard: a grey fill, readable on white groups and on the grey background alike.
  secondary: "border border-line bg-surface text-ink hover:bg-subtle active:bg-fill",
  // Plain: tinted text only, for the lighter actions of a row.
  ghost: "text-accent-ink hover:bg-accent-soft active:bg-accent-soft",
  // Destructive: red, never the prominent style.
  danger: "bg-bad-soft text-bad hover:bg-bad/15 active:bg-bad/15",
};

export function buttonCls(variant: BtnVariant = "secondary", size: "sm" | "md" = "md") {
  return cn(
    "inline-flex min-w-11 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-[background-color,border-color,transform] duration-100 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40",
    // Both sizes keep the 44-point touch target; "sm" is only narrower.
    size === "md" ? "h-11 px-5 text-[16px]" : "h-11 px-3.5 text-[15px]",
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
    <div className="inline-flex h-[52px] max-w-full items-center overflow-x-auto rounded-full bg-fill p-1" role="tablist">
      {items.map((i) => (
        <Link
          key={i.key}
          href={i.href}
          role="tab"
          aria-selected={i.key === active}
          scroll={false}
          className={cn(
            "flex h-full items-center whitespace-nowrap rounded-full px-4 text-[15px] transition-colors",
            i.key === active ? "bg-surface font-semibold text-ink shadow-[0_1px_3px_rgb(0_0_0/0.12)]" : "text-ink-2 hover:text-ink",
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
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="text-[20px] font-semibold tracking-[-0.01em] text-ink">{title}</div>
      {text && <p className="mt-1.5 max-w-sm text-[16px] leading-snug text-muted">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "ok" | "bad" | "warn" }) {
  return (
    <div className="min-w-0">
      <div className="text-[14px] text-muted">{label}</div>
      <div className={cn("num mt-1 font-[family-name:var(--font-display)] text-[22px] font-semibold tracking-[-0.02em]", tone === "bad" && "text-bad", tone === "ok" && "text-ok", tone === "warn" && "text-warn")}>
        {value}
      </div>
      {sub && <div className="mt-0.5 text-[13.5px] text-muted">{sub}</div>}
    </div>
  );
}

export const th = "h-10 px-2.5 xl:px-4 text-left text-[13px] font-medium text-muted first:pl-5 last:pr-5";
export const td = "h-14 px-2.5 xl:px-4 text-[16px] first:pl-5 last:pr-5";
