import { api, gib, type Server } from "@/lib/api";
import { purgeCache } from "../actions";
import { AddServerForm } from "@/components/Forms";
import { CreateButton } from "@/components/ui/Modal";
import { Badge, Button, Card, DataList, Hidden, Notice, PageHeader, Table, Td, Th, THead, Tr, ago } from "@/components/ui";
import AutoRefresh from "@/components/AutoRefresh";
import { can } from "@/lib/authz";

export const dynamic = "force-dynamic";

export default async function ServersPage() {
  const [servers, canAdd, canPurge] = await Promise.all([api<Server[]>("/api/v1/servers"), can({ server: ["add"] }), can({ server: ["purge"] })]);
  return (
    <>
      <AutoRefresh ms={5000} active={servers.length === 0 || servers.some((s) => s.status !== "online")} />
      <PageHeader title="Servers" description="GPU and CPU machines running the Byrgi agent. You pick the server for each deployment."
        actions={canAdd && (
          <CreateButton label="Add server" title="Add a server" description="Creates a one-time install command for a GPU or CPU machine.">
            <AddServerForm />
          </CreateButton>
        )} />

      {servers.length === 0 && (
        <Card title="No servers yet" description={canAdd ? "Add a server to get a one-line install command for a GPU or CPU machine." : "An operator or admin adds servers."} />
      )}

      {servers.map((s) => {
        const c = s.capabilities;
        return (
          <Card key={s.id} title={<span className="flex items-center gap-2.5">{s.name} <Badge status={s.status} /></span>}
            description={`last seen ${ago(s.last_seen_at)} · agent ${s.agent_version || "-"}`}>
            {s.status === "pending" ? (
              <p className="text-fg-muted">Joined, waiting for the agent to connect.</p>
            ) : (
              <>
                <DataList className="lg:grid-cols-3" items={[
                  { label: "Host", value: `${c.hostname} · ${c.os}` },
                  { label: "CPU / RAM", value: `${c.cpu_count} cores · ${gib(c.memory_bytes)}` },
                  { label: "Docker", value: c.docker_version || "-" },
                  { label: "Model cache disk", value: `${gib(c.disk_free_bytes)} free of ${gib(c.disk_total_bytes)}` },
                  { label: "NVIDIA driver / CUDA", value: `${c.nvidia_driver_version || "-"} / ${c.cuda_version || "-"}` },
                  { label: "Container Toolkit", value: c.nvidia_container_toolkit ? "yes" : "no" },
                ]} />
                {(c.gpus?.length ?? 0) > 0 && (
                  <div className="overflow-hidden rounded-md border border-border">
                    <Table>
                      <THead><tr><Th>GPU</Th><Th>Name</Th><Th>VRAM used / total</Th><Th>Compute</Th></tr></THead>
                      <tbody>
                        {c.gpus!.map((g) => (
                          <Tr key={g.index}>
                            <Td>{g.index}</Td><Td>{g.name}</Td>
                            <Td>{gib(g.memory_used_bytes)} / {gib(g.memory_total_bytes)}</Td>
                            <Td>{g.compute_capability}</Td>
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                )}
                {(c.model_cache?.length ?? 0) > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="overflow-hidden rounded-md border border-border">
                      <Table>
                        <THead><tr><Th>Cached model</Th><Th>Commit</Th><Th num>Size</Th><Th>State</Th><Th /></tr></THead>
                        <tbody>
                          {c.model_cache!.map((m) => (
                            <Tr key={m.repo + m.commit}>
                              <Td>{m.repo}</Td>
                              <Td><code>{m.commit.slice(0, 12)}</code></Td>
                              <Td num>{gib(m.bytes)}</Td>
                              <Td>
                                <Badge status={m.complete ? "verified" : "partial"} />
                                {m.in_use && <span className="ml-1.5 text-xs text-fg-muted">in use</span>}
                              </Td>
                              <Td>
                                {canPurge && !m.in_use && (
                                  <form action={purgeCache}>
                                    <Hidden name="server_id" value={s.id} />
                                    <Hidden name="repo" value={m.repo} />
                                    <Hidden name="commit" value={m.commit} />
                                    <Button variant="danger" size="sm" title="Delete these weights from the server">Delete</Button>
                                  </form>
                                )}
                              </Td>
                            </Tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>
                    <p className="text-xs text-fg-muted">Weights in use by a container cannot be deleted. Partial downloads resume on the next deploy.</p>
                  </div>
                )}
                {c.warnings?.map((w) => <Notice key={w} className="mb-0">{w}</Notice>)}
              </>
            )}
            <code className="self-start text-fg-subtle">{s.id}</code>
          </Card>
        );
      })}
    </>
  );
}
