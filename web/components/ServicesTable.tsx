import Link from "next/link";
import type { Service } from "@/lib/api";
import { Badge, Card, EmptyRow, Sub, Table, Td, Th, THead, Tr } from "@/components/ui";

export function kindLabel(s: Service): string {
  switch (s.kind) {
    case "model": return `model · ${String(s.spec.hf_repo ?? "")}`;
    case "mcp": return `MCP gateway · ${((s.spec.servers as unknown[]) ?? []).length} server(s)`;
    case "agent": return `agent · model ${String(s.spec.model ?? "")}${s.spec.mcp ? ` + tools (${String(s.spec.mcp)})` : ""}`;
    default: return `app · ${String(s.spec.image ?? "")}`;
  }
}

export default function ServicesTable({ services, title = "Services", deployHref = "/services/new", showProject = true }: {
  services: Service[]; title?: string; deployHref?: string; showProject?: boolean;
}) {
  return (
    <Card title={title} flush>
      <Table>
        <THead>
          <tr><Th>Name</Th><Th>Kind</Th><Th>Server</Th><Th>Status</Th><Th>Endpoint</Th></tr>
        </THead>
        <tbody>
          {services.map((s) => (
            <Tr key={s.id}>
              <Td><Link href={`/services/${s.id}`} className="font-medium">{s.name}</Link>{showProject && <Sub>{s.project}/{s.environment}</Sub>}</Td>
              <Td muted>{kindLabel(s)}</Td>
              <Td>{s.server_name}</Td>
              <Td><Badge status={s.status} /></Td>
              <Td>{s.endpoint ? <code>{s.endpoint}</code> : <span className="text-fg-subtle">internal</span>}</Td>
            </Tr>
          ))}
          {services.length === 0 && (
            <EmptyRow cols={5}>No services yet. <Link href={deployHref}>Deploy your first model or app.</Link></EmptyRow>
          )}
        </tbody>
      </Table>
    </Card>
  );
}
