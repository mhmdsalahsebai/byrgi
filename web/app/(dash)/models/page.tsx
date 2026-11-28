import Link from "next/link";
import { api, gib, num, type Gateway, type ManagedModel } from "@/lib/api";
import { Badge, Button, ButtonLink, Card, EmptyRow, Hidden, Notice, PageHeader, Sub, Table, Td, Th, THead, Tr } from "@/components/ui";
import AutoRefresh from "@/components/AutoRefresh";
import { can } from "@/lib/authz";
import { serviceAction } from "../actions";

export const dynamic = "force-dynamic";

const ACTIVE = ["queued", "pulling", "downloading", "verifying", "starting", "deleting"];

export default async function ModelsPage() {
  const [models, gateway, canDeploy, canManage, canChat] = await Promise.all([
    api<ManagedModel[]>("/api/v1/models"), api<Gateway>("/api/v1/gateway"),
    can({ service: ["deploy"] }), can({ service: ["manage"] }), can({ playground: ["chat"] }),
  ]);
  const busy = models.some((m) => ACTIVE.includes(m.status) || (m.status === "running" && m.gateway_status === "pending"));
  return (
    <>
      <AutoRefresh active={busy} ms={4000} />
      <PageHeader title="Models"
        description={<>
          Every running model is registered in the gateway as <code>&lt;project&gt;/&lt;service&gt;</code>
          {gateway.public_url && <> at <code>{gateway.public_url.replace(/\/$/, "")}/v1</code></>}. Weights are pinned to a commit and
          checksum-verified on download.
        </>}
        actions={<>
          {canChat && <ButtonLink href="/playground" variant="secondary">Open playground</ButtonLink>}
          {canDeploy && <ButtonLink href="/services/new?kind=model">Deploy a model</ButtonLink>}
        </>} />
      {!gateway.configured && <Notice>The gateway is not configured, so models are only reachable on their own domains.</Notice>}
      <Card flush>
        <Table>
          <THead>
            <tr><Th>Gateway model</Th><Th>Hugging Face</Th><Th>License</Th><Th num>Weights</Th><Th>Server</Th><Th>Status</Th><Th>Gateway</Th><Th num>Req · 30d</Th><Th /></tr>
          </THead>
          <tbody>
            {models.map((m) => (
              <Tr key={m.service_id}>
                <Td nowrap><Link href={`/services/${m.service_id}`}><code>{m.gateway_model}</code></Link></Td>
                <Td>{m.hf_repo}<Sub>{m.revision}{m.commit && m.commit !== m.revision ? ` · ${m.commit.slice(0, 12)}` : ""}</Sub></Td>
                <Td>
                  {m.license || "unknown"}
                  {m.gated && <Sub>gated</Sub>}
                  {m.license_acked_at && <Sub>acknowledged {new Date(m.license_acked_at).toLocaleDateString()}</Sub>}
                </Td>
                <Td num>{gib(m.weights_bytes)}<Sub>~{gib(m.est_vram_bytes)} VRAM</Sub></Td>
                <Td>{m.server_name}</Td>
                <Td><Badge status={m.status} /></Td>
                <Td className="max-w-64">
                  <Badge status={m.gateway_status} />
                  {m.gateway_error && <Sub>{m.gateway_error}</Sub>}
                </Td>
                <Td num>{num(m.requests_30d)}<Sub>{num(m.tokens_30d)} tok</Sub></Td>
                <Td>
                  <div className="flex justify-end gap-1.5">
                    {canChat && m.status === "running" && m.gateway_status === "registered" && (
                      <ButtonLink href={`/playground?model=${encodeURIComponent(m.gateway_model)}`} variant="secondary" size="sm">Chat</ButtonLink>
                    )}
                    {canManage && m.status !== "deleting" && (
                      <>
                        <form action={serviceAction}>
                          <Hidden name="id" value={m.service_id} />
                          <Button name="action" value="redeploy" variant="secondary" size="sm">Redeploy</Button>
                        </form>
                        {m.status === "running" && (
                          <form action={serviceAction}>
                            <Hidden name="id" value={m.service_id} />
                            <Button name="action" value="stop" variant="secondary" size="sm">Stop</Button>
                          </form>
                        )}
                        <form action={serviceAction}>
                          <Hidden name="id" value={m.service_id} />
                          <Hidden name="back" value="/models" />
                          <Button name="action" value="delete" variant="danger" size="sm">Delete</Button>
                        </form>
                      </>
                    )}
                  </div>
                </Td>
              </Tr>
            ))}
            {models.length === 0 && <EmptyRow cols={9}>No models deployed yet.</EmptyRow>}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
