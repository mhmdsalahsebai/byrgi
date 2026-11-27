export function Badge({ status }: { status: string }) {
  return <span className={`badge s-${status}`}>{status}</span>;
}

export function Progress({ value }: { value: number }) {
  return (
    <div className="progress" aria-label={`${Math.round(value * 100)}%`}>
      <div style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
    </div>
  );
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
