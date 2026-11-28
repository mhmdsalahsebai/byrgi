import Link from "next/link";
import { gib, num, type ManagedModel } from "@/lib/api";
import { serviceAction } from "@/app/(dash)/actions";
import { Badge, Button, ButtonLink, Card, EmptyRow, Hidden, Sub, Table, Td, Th, THead, Tr } from "@/components/ui";

const SOURCE_LABEL: Record<string, string> = {
  huggingface: "Hugging Face", modelscope: "ModelScope", local: "folder on the server", s3: "S3", external: "hosted API",
};

export const MODEL_ACTIVE = ["queued", "pulling", "downloading", "verifying", "starting", "deleting"];

export function modelsBusy(models: ManagedModel[]) {
  return models.some((m) => MODEL_ACTIVE.includes(m.status) || ((m.status === "running" || m.source === "external") && m.gateway_status === "pending"));
}

export function ModelsTable({ models, canChat, canManage, back, empty }: {
  models: ManagedModel[]; canChat: boolean; canManage: boolean; back: string; empty?: React.ReactNode;
}) {
  return (
    <Card flush>
      <Table>
        <THead>
          <tr><Th>Gateway model</Th><Th>Source</Th><Th>License</Th><Th num>Weights</Th><Th>Server</Th><Th>Status</Th><Th>Gateway</Th><Th num>Req · 30d</Th><Th /></tr>
        </THead>
        <tbody>
          {models.map((m) => {
            const hosted = m.source === "external";
            const hub = m.source === "huggingface" || m.source === "modelscope";
            const ready = (m.status === "running" || hosted) && m.gateway_status === "registered";
            return (
            <Tr key={m.service_id}>
              <Td nowrap><Link href={`/services/${m.service_id}`}><code>{m.gateway_model}</code></Link></Td>
              <Td>
                {m.weights}
                <Sub>{SOURCE_LABEL[m.source] ?? m.source}{hub && ` · ${m.revision}`}{hub && m.commit && m.commit !== m.revision ? ` · ${m.commit.slice(0, 12)}` : ""}</Sub>
              </Td>
              <Td>
                {hub ? (m.license || "unknown") : <span className="text-fg-subtle">{hosted ? "provider terms" : "not checked"}</span>}
                {m.gated && <Sub>gated</Sub>}
                {m.license_acked_at && <Sub>acknowledged {new Date(m.license_acked_at).toLocaleDateString()}</Sub>}
              </Td>
              <Td num>{hub && m.weights_bytes ? <>{gib(m.weights_bytes)}<Sub>~{gib(m.est_vram_bytes)} VRAM</Sub></> : <span className="text-fg-subtle">—</span>}</Td>
              <Td>
                {hosted ? <span className="text-fg-subtle">hosted</span> : m.server_name}
                {!hosted && m.server_status !== "online" && <Sub><span className="text-danger">server {m.server_status}</span></Sub>}
              </Td>
              <Td><Badge status={m.status} /></Td>
              <Td className="max-w-64">
                <Badge status={m.gateway_status} />
                {m.gateway_error && <Sub>{m.gateway_error}</Sub>}
              </Td>
              <Td num>{num(m.requests_30d)}<Sub>{num(m.tokens_30d)} tok</Sub></Td>
              <Td>
                <div className="flex justify-end gap-1.5">
                  {canChat && ready && (
                    <ButtonLink href={`/projects/${encodeURIComponent(m.project)}/playground?model=${encodeURIComponent(m.gateway_model)}${m.environment !== "production" ? `&env=${encodeURIComponent(m.environment)}` : ""}`}
                      variant="secondary" size="sm">Chat</ButtonLink>
                  )}
                  {canManage && m.status !== "deleting" && (
                    <>
                      {!hosted && (
                        <form action={serviceAction}>
                          <Hidden name="id" value={m.service_id} />
                          <Button name="action" value="redeploy" variant="secondary" size="sm">Redeploy</Button>
                        </form>
                      )}
                      {!hosted && m.status === "running" && (
                        <form action={serviceAction}>
                          <Hidden name="id" value={m.service_id} />
                          <Button name="action" value="stop" variant="secondary" size="sm">Stop</Button>
                        </form>
                      )}
                      <form action={serviceAction}>
                        <Hidden name="id" value={m.service_id} />
                        <Hidden name="back" value={back} />
                        <Button name="action" value="delete" variant="danger" size="sm">Delete</Button>
                      </form>
                    </>
                  )}
                </div>
              </Td>
            </Tr>
            );
          })}
          {models.length === 0 && <EmptyRow cols={9}>{empty ?? "No models deployed yet."}</EmptyRow>}
        </tbody>
      </Table>
    </Card>
  );
}
