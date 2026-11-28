import Link from "next/link";

export function Logo({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="9" className="fill-ink" />
      <path d="M10 9h6.5a7 7 0 0 1 0 14H10z" className="fill-primary" />
      <circle cx="16.5" cy="16" r="3" className="fill-ink" />
    </svg>
  );
}

export function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 text-fg hover:no-underline">
      <Logo />
      <span className="font-display text-xl font-extrabold tracking-tight">Byrgi</span>
    </Link>
  );
}
