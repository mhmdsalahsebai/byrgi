import Link from "next/link";
import { api, type Server, type Service } from "@/lib/api";
import ServicesTable from "@/components/ServicesTable";
import AutoRefresh from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

export default async function Overview() {
  const [services, servers] = await Promise.all([api<Service[]>("/api/v1/services"), api<Server[]>("/api/v1/servers")]);
  const gpus = servers.reduce((n, s) => n + (s.capabilities.gpus?.length ?? 0), 0);
  const busy = services.some((s) => ["queued", "pulling", "downloading", "verifying", "starting"].includes(s.status));
  return (
    <>
      <AutoRefresh active={busy} />
      <div className="header">
        <div>
          <h1>Overview</h1>
          <p className="muted">
            {servers.filter((s) => s.status === "online").length}/{servers.length} servers online · {gpus} GPUs ·{" "}
            {services.filter((s) => s.status === "running").length}/{services.length} services running
          </p>
        </div>
      </div>
      {servers.length === 0 ? (
        <div className="card stack">
          <h2>Get started</h2>
          <p>1. Create a project, 2. add a server (GPU or CPU), 3. deploy a model or an app.</p>
          <div className="row">
            <Link className="button" href="/projects">Create a project</Link>
            <Link className="button" href="/servers">Add a server</Link>
          </div>
        </div>
      ) : (
        <ServicesTable services={services} />
      )}
    </>
  );
}
