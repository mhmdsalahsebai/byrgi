import Link from "next/link";
import type { ReactNode } from "react";

// Top-bar icon buttons: round, no border, muted icon that darkens on hover.
const iconButton =
  "inline-flex size-9 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-subtle hover:text-fg hover:no-underline";

export function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={iconButton}>{children}</button>
  );
}

export function IconLink({ href, label, children }: { href: string; label: string; children: ReactNode }) {
  return <Link href={href} aria-label={label} title={label} className={iconButton}>{children}</Link>;
}
