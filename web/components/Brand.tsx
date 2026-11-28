import Link from "next/link";

/** The Byrgi mark (same as the public site). Follows the text color. */
export function Logo({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden fill="currentColor">
      <path d="M4 24a12 12 0 0 1 24 0h-4a8 8 0 0 0-16 0Z" />
      <path d="M2 24a14 14 0 0 1 3.2-8.9l2.9 2.8A10 10 0 0 0 6 24Z" opacity=".55" />
      <path d="M30 24a14 14 0 0 0-3.2-8.9l-2.9 2.8A10 10 0 0 1 26 24Z" opacity=".55" />
      <path d="M8.4 12.2A14 14 0 0 1 14 10.1v4a10 10 0 0 0-2.8 1Z" opacity=".75" />
      <path d="M23.6 12.2A14 14 0 0 0 18 10.1v4a10 10 0 0 1 2.8 1Z" opacity=".75" />
      <circle cx="16" cy="24" r="3" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return <span className={className ?? "font-display text-xl font-normal tracking-tight"}>byrgi</span>;
}

export function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2 text-fg hover:no-underline">
      <Logo />
      <Wordmark />
    </Link>
  );
}
