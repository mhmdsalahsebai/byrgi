import Link from "next/link";
import type { Service } from "@/lib/api";
import { Badge } from "@/components/ui";

export function kindLabel(s: Service): string {
  switch (s.kind) {
    case "model": return `model · ${String(s.spec.hf_repo ?? "")}`;
    case "mcp": return `MCP gateway · ${((s.spec.servers as unknown[]) ?? []).length} server(s)`;
    case "agent": return `agent · model ${String(s.spec.model ?? "")}${s.spec.mcp ? ` + tools (${String(s.spec.mcp)})` : ""}`;
    default: return `app · ${String(s.spec.image ?? "")}`;
  }
}

export default function ServicesTable({ services }: { services: Service[] }) {
  if (services.length === 0)
    return (
      <div className="card">
        <p>No services yet. <Link href="/services/new">Deploy your first model or app.</Link></p>
      </div>
    );
  return (
    <div className="card table-wrap">
      <table>
        <thead>
          <tr><th>Name</th><th>Project</th><th>Kind</th><th>Server</th><th>Status</th><th>Endpoint</th></tr>
        </thead>
        <tbody>
          {services.map((s) => (
            <tr key={s.id}>
              <td><Link href={`/services/${s.id}`}>{s.name}</Link></td>
              <td>{s.project}/{s.environment}</td>
              <td>{kindLabel(s)}</td>
              <td>{s.server_name}</td>
              <td><Badge status={s.status} /></td>
              <td>{s.endpoint ? <code>{s.endpoint}</code> : <span className="muted">internal</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
