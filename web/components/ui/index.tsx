// Byrgi design-system primitives. Pages build UI only from these and from
// token utilities (bg-surface, text-fg-muted, border-border, ...). See
// app/globals.css for the tokens and scripts/check-design.mjs for the rules.
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { renderSVG } from "uqr";
import { cn } from "./cn";

export { cn };

// ---------- Buttons ----------

type Variant = "primary" | "ink" | "accent" | "secondary" | "danger" | "ghost";
type Size = "sm" | "md";

const buttonBase =
  "inline-flex items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap transition duration-200 ease-out " +
  "disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring hover:no-underline";
const buttonVariants: Record<Variant, string> = {
  primary: "bg-primary text-primary-fg shadow-card hover:bg-primary-hover hover:text-primary-fg",
  ink: "bg-ink text-ink-fg hover:bg-ink/85 hover:text-ink-fg",
  accent: "bg-accent text-accent-fg hover:bg-accent-hover hover:text-accent-fg",
  secondary: "border border-border-strong bg-surface text-fg hover:bg-subtle hover:text-fg",
  danger: "border border-border-strong bg-surface text-danger hover:border-danger hover:bg-danger-soft hover:text-danger",
  ghost: "text-fg-muted hover:bg-subtle hover:text-fg",
};
const buttonSizes: Record<Size, string> = { sm: "h-8 px-3.5 text-xs", md: "h-10 px-5 text-sm" };

export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(buttonBase, buttonVariants[variant], buttonSizes[size], className);
}

export function Button({ variant = "primary", size = "md", className, type = "submit", ...props }:
  ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />;
}

export function ButtonLink({ variant = "primary", size = "md", className, ...props }:
  ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}

// ---------- Layout ----------

export { PageHeader } from "./PageHeader";

// ---------- Icon actions ----------
// Page and card actions are round icon buttons with a tooltip, so every
// title row reads the same: title on the left, icons on the right.

type ActionVariant = "primary" | "secondary" | "danger";
const actionBase =
  "group/action relative inline-flex shrink-0 items-center justify-center rounded-full transition duration-200 ease-out " +
  "disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring hover:no-underline";
const actionVariants: Record<ActionVariant, string> = {
  primary: "bg-primary text-primary-fg shadow-card hover:bg-primary-hover hover:text-primary-fg",
  secondary: "border border-border-strong bg-surface text-fg-muted hover:bg-subtle hover:text-fg",
  danger: "border border-border-strong bg-surface text-danger hover:border-danger hover:bg-danger-soft hover:text-danger",
};
const actionSizes: Record<Size, string> = { sm: "size-8", md: "size-9" };
const actionIcon: Record<Size, string> = { sm: "size-4", md: "size-4.5" };

export function actionClass(variant: ActionVariant = "secondary", size: Size = "md", className?: string) {
  return cn(actionBase, actionVariants[variant], actionSizes[size], className);
}

/** Tooltip for an icon action; opens below, aligned to the right edge so it never leaves the page. */
function ActionTip({ label }: { label: ReactNode }) {
  return (
    <span aria-hidden className="pointer-events-none absolute top-full right-0 z-40 mt-2 rounded-md bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-ink-fg opacity-0 shadow-pop transition-opacity group-hover/action:opacity-100 group-hover/action:delay-300 group-focus-visible/action:opacity-100">
      {label}
    </span>
  );
}

export function ActionButton({ label, icon, variant = "secondary", size = "md", className, type = "submit", ...props }:
  Omit<ComponentProps<"button">, "children"> & { label: string; icon: ReactNode; variant?: ActionVariant; size?: Size }) {
  return (
    <button type={type} aria-label={label} className={actionClass(variant, size, className)} {...props}>
      <span className={cn("inline-flex *:size-full", actionIcon[size])}>{icon}</span>
      <ActionTip label={label} />
    </button>
  );
}

export function ActionLink({ label, icon, variant = "secondary", size = "md", className, ...props }:
  Omit<ComponentProps<typeof Link>, "children"> & { label: string; icon: ReactNode; variant?: ActionVariant; size?: Size }) {
  return (
    <Link aria-label={label} className={actionClass(variant, size, className)} {...props}>
      <span className={cn("inline-flex *:size-full", actionIcon[size])}>{icon}</span>
      <ActionTip label={label} />
    </Link>
  );
}

export function Card({ title, description, actions, children, className, flush }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string;
  /** No padding around children (for tables). */
  flush?: boolean;
}) {
  const header = title || actions;
  return (
    <section className={cn("mb-5 rounded-card border border-border bg-surface", className)}>
      {header && (
        <div className={cn("flex flex-wrap items-start justify-between gap-3 px-6 pt-6", flush && "pb-4")}>
          <div>
            {title && <h2>{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-fg-muted">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children !== undefined && <div className={cn(flush ? "overflow-hidden rounded-b-card" : "flex flex-col gap-4 p-6", header && !flush && "pt-3", !header && flush && "rounded-t-card")}>{children}</div>}
    </section>
  );
}

/** Two-column settings row: title and description on the left, content on the right. */
export function Section({ title, description, aside, children }: {
  title: ReactNode; description?: ReactNode; aside?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="grid gap-6 border-b border-border py-10 first:pt-2 last:border-b-0 md:grid-cols-5">
      <div className="md:col-span-2">
        <h2>{title}</h2>
        {description && <p className="mt-1 text-sm text-fg-muted">{description}</p>}
        {aside && <div className="mt-4">{aside}</div>}
      </div>
      <div className="flex min-w-0 flex-col gap-4 md:col-span-3">{children}</div>
    </section>
  );
}

export function Grid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid gap-4 sm:grid-cols-2", className)}>{children}</div>;
}

export function Inline({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-2", className)}>{children}</div>;
}

// ---------- Forms ----------

const control =
  "w-full rounded-md border border-border-strong bg-surface px-3.5 text-sm text-fg placeholder:text-fg-subtle hover:border-fg-subtle " +
  "transition-colors focus:border-accent focus:outline-none focus:ring-3 focus:ring-ring disabled:bg-subtle disabled:text-fg-muted " +
  "aria-invalid:border-danger";

export function Field({ label, hint, error, status, children, className }: {
  label: ReactNode; hint?: ReactNode; error?: ReactNode; status?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <span className="text-sm font-medium text-fg">
        {label}
        {hint && <span className="ml-1.5 font-normal text-fg-subtle">{hint}</span>}
      </span>
      {children}
      {status}
      {error && <span className="text-xs text-danger">{error}</span>}
    </label>
  );
}

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(control, "h-10", className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(control, "h-10 pr-8", className)} {...props} />;
}

export function Textarea({ className, mono = true, ...props }: ComponentProps<"textarea"> & { mono?: boolean }) {
  return <textarea className={cn(control, "min-h-20 py-2", mono && "font-mono text-xs", className)} {...props} />;
}

export function Checkbox({ label, hint, className, ...props }: Omit<ComponentProps<"input">, "type"> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <label className={cn("flex items-start gap-2.5 text-sm", className)}>
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 rounded-sm accent-accent" {...props} />
      <span>
        <span className="font-medium">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-fg-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** A row of selectable cards backed by radio inputs (one value per group). */
export function ChoiceCards({ name, value, onChange, options, className }: {
  name: string; value: string; onChange?: (value: string) => void;
  options: { value: string; label: ReactNode; hint?: ReactNode }[]; className?: string;
}) {
  return (
    <div role="radiogroup" className={cn("grid gap-2 sm:grid-cols-2 lg:grid-cols-4", className)}>
      {options.map((o) => (
        <label key={o.value}
          className="relative flex cursor-pointer flex-col gap-0.5 rounded-lg border border-border-strong bg-surface px-4 py-3.5 transition-colors hover:border-fg-subtle has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:outline-3 has-focus-visible:outline-ring">
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange?.(o.value)} className="sr-only" />
          <span className="text-sm font-medium text-fg">{o.label}</span>
          {o.hint && <span className="text-xs text-fg-muted">{o.hint}</span>}
        </label>
      ))}
    </div>
  );
}

/** Pass-through for hidden form values, so pages need no raw <input>. */
export function Hidden({ name, value }: { name: string; value: string | number }) {
  return <input type="hidden" name={name} value={value} />;
}

export function FieldStatus({ tone, children }: { tone: "success" | "warning" | "danger"; children: ReactNode }) {
  const dot = { success: "bg-success", warning: "bg-warning", danger: "bg-danger" }[tone];
  const text = { success: "text-success", warning: "text-warning", danger: "text-danger" }[tone];
  return (
    <span className={cn("flex items-center gap-1.5 text-xs font-medium", text)}>
      <span className={cn("size-1.5 rounded-full", dot)} />
      {children}
    </span>
  );
}

// ---------- Feedback ----------

type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "primary";
const toneSoft: Record<Tone, string> = {
  neutral: "bg-subtle text-fg-muted",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  info: "bg-info-soft text-info",
  primary: "bg-accent-soft text-accent-text",
};

export function Pill({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", toneSoft[tone], className)}>
      {children}
    </span>
  );
}

const statusTone: Record<string, Tone> = {
  running: "success", online: "success", registered: "success", active: "success", verified: "success",
  failed: "danger", offline: "danger", unreachable: "danger", error: "danger", banned: "danger",
  queued: "warning", pulling: "warning", downloading: "warning", verifying: "warning", starting: "warning", partial: "warning",
  deleting: "neutral", stopped: "neutral", none: "neutral", pending: "neutral", disabled: "neutral", revoked: "neutral", expired: "neutral",
  admin: "primary", operator: "info", viewer: "neutral",
};

export function Badge({ status }: { status: string }) {
  const tone = statusTone[status] ?? "neutral";
  const dot = { neutral: "bg-fg-subtle", success: "bg-success", warning: "bg-warning", danger: "bg-danger", info: "bg-info", primary: "bg-accent" }[tone];
  return (
    <Pill tone={tone}>
      <span className={cn("size-1.5 rounded-full", dot)} />
      {status}
    </Pill>
  );
}

export function Notice({ tone = "warning", title, children, actions, className }: {
  tone?: "warning" | "danger" | "info" | "success"; title?: ReactNode; children?: ReactNode; actions?: ReactNode; className?: string;
}) {
  const border = { warning: "border-warning", danger: "border-danger", info: "border-info", success: "border-success" }[tone];
  return (
    <div role={tone === "danger" ? "alert" : "status"}
      className={cn("mb-5 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-l-3 px-4 py-3 text-sm", toneSoft[tone], border, className)}>
      <div className="min-w-0 flex-1 text-fg">
        {title && <div className="font-medium">{title}</div>}
        {children && <div className="whitespace-pre-wrap break-words">{children}</div>}
      </div>
      {actions}
    </div>
  );
}

export function ErrorText({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="text-sm text-danger">{children}</p>;
}

export function Progress({ value }: { value: number }) {
  const pct = Math.min(100, Math.max(0, value * 100));
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-subtle" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
    </div>
  );
}

// ---------- Data ----------

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full border-collapse text-sm", className)}>{children}</table>
    </div>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return <thead className="border-b border-border">{children}</thead>;
}

export function Th({ children, num, className }: { children?: ReactNode; num?: boolean; className?: string }) {
  return (
    <th className={cn("px-6 py-3 text-left text-xs font-medium text-fg-subtle whitespace-nowrap", num && "text-right", className)}>
      {children}
    </th>
  );
}

export function Tr({ children }: { children: ReactNode }) {
  return <tr className="border-b border-border transition-colors last:border-b-0 hover:bg-subtle/60">{children}</tr>;
}

export function Td({ children, num, muted, nowrap, className, colSpan }: {
  children?: ReactNode; num?: boolean; muted?: boolean; nowrap?: boolean; className?: string; colSpan?: number;
}) {
  return (
    <td colSpan={colSpan} className={cn("px-6 py-4 align-top", num && "text-right tabular-nums whitespace-nowrap", muted && "text-fg-muted",
      nowrap && "whitespace-nowrap", className)}>
      {children}
    </td>
  );
}

export function EmptyRow({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="px-6 py-12 text-center text-fg-muted">{children}</td>
    </tr>
  );
}

export function Sub({ children }: { children: ReactNode }) {
  return <div className="mt-0.5 text-xs text-fg-subtle">{children}</div>;
}

export function DataList({ items, className }: { items: { label: ReactNode; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-4 sm:grid-cols-2", className)}>
      {items.map((it, i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs text-fg-muted">{it.label}</dt>
          <dd className="mt-0.5 break-words">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Stat({ label, value, hint }: { label: ReactNode; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-card border border-border bg-surface p-5">
      <div className="text-xs font-medium text-fg-muted">{label}</div>
      <div className="mt-3 font-display text-4xl font-normal tracking-tight tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-xs text-fg-subtle">{hint}</div>}
    </div>
  );
}

export function Stats({ children }: { children: ReactNode }) {
  return <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">{children}</div>;
}

export function CodeBlock({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <pre className={cn("overflow-x-auto rounded-lg border border-border bg-subtle p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all", className)}>
      {children}
    </pre>
  );
}

export function Tabs({ items }: { items: { href: string; label: ReactNode; active: boolean }[] }) {
  return (
    <nav className="inline-flex flex-wrap gap-1 rounded-full border border-border bg-subtle p-1">
      {items.map((it) => (
        <Link key={it.href} href={it.href} aria-current={it.active ? "page" : undefined}
          className={cn("rounded-full px-3.5 py-1.5 text-sm font-medium text-fg-muted hover:text-fg hover:no-underline",
            it.active && "bg-surface text-fg shadow-card")}>
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

export function BarChart({ data, label }: { data: { key: string; value: number; title: string }[]; label: string }) {
  const peak = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex h-32 items-end gap-0.5 pt-2" role="img" aria-label={label}>
      {data.map((d) => (
        <div key={d.key} title={d.title} className="min-w-0.5 flex-1 rounded-t-sm bg-accent opacity-80 transition-opacity hover:opacity-100"
          style={{ height: `${Math.max(d.value ? 2 : 0, (d.value / peak) * 100)}%` }} />
      ))}
    </div>
  );
}

export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const initials = name.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
  const sz = { sm: "size-7 text-xs", md: "size-9 text-sm", lg: "size-16 text-xl" }[size];
  return (
    <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-accent-soft font-medium text-accent-text", sz)}>
      {initials}
    </span>
  );
}

export function ago(iso: string | Date | null | undefined): string {
  if (!iso) return "never";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${Math.max(0, s)}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

/** QR code for authenticator setup. Always dark-on-white so phones can scan it in dark mode too. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const svg = renderSVG(value, { whiteColor: "#ffffff", blackColor: "#111111", border: 2 });
  return <div role="img" aria-label={label} className="size-44 overflow-hidden rounded-md border border-border" dangerouslySetInnerHTML={{ __html: svg }} />;
}
