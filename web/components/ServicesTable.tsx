import Link from "next/link";
import type { Service } from "@/lib/api";
import { Badge, Card, EmptyRow, Sub, Table, Td, Th, THead, Tr } from "@/components/ui";

const PROVIDERS: Record<string, string> = {
  openai: "OpenAI", anthropic: "Anthropic", gemini: "Gemini", mistral: "Mistral", groq: "Groq", deepseek: "DeepSeek", xai: "xAI",
  together: "Together AI", fireworks: "Fireworks AI", openrouter: "OpenRouter", "openai-compatible": "OpenAI-compatible",
};

/** Where a model service's weights (or API) come from, e.g. "Anthropic · claude-sonnet-5-5" or "s3://models/llama". */
export function modelSourceLabel(s: Pick<Service, "driver" | "spec">): string {
  const sp = s.spec;
  if (s.driver === "model.external") return `${PROVIDERS[String(sp.provider)] ?? String(sp.provider)} · ${String(sp.model ?? "")}`;
  switch (sp.source) {
    case "modelscope": return `ModelScope · ${String(sp.hf_repo ?? "")}`;
    case "local": return `folder · ${String(sp.local_path ?? "")}`;
    case "s3": return String((sp.s3 as { url?: string } | undefined)?.url ?? "S3");
    default: return String(sp.hf_repo ?? "");
  }
}

export function kindLabel(s: Service): string {
  switch (s.kind) {
    case "model": return `model · ${modelSourceLabel(s)}`;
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
              <Td>{s.server_name || <span className="text-fg-subtle">hosted</span>}</Td>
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
