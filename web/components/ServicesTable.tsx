import Link from "next/link";
import type { Service } from "@/lib/api";
import { Badge } from "@/components/ui";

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
              <td>{s.kind === "model" ? `model · ${String(s.spec.hf_repo ?? "")}` : `app · ${String(s.spec.image ?? "")}`}</td>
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
