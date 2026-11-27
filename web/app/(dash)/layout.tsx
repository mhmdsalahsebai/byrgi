import Link from "next/link";

export default function DashLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <nav className="nav">
        <Link href="/" className="brand">Byrgi</Link>
        <Link href="/services">Services</Link>
        <Link href="/servers">Servers</Link>
        <Link href="/projects">Projects</Link>
        <span className="spacer" />
        <Link href="/services/new" className="button small">Deploy</Link>
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
