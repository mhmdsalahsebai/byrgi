import Link from "next/link";
import { api, type Service } from "@/lib/api";
import ServicesTable from "@/components/ServicesTable";

export const dynamic = "force-dynamic";

export default async function ServicesPage() {
  const services = await api<Service[]>("/api/v1/services");
  return (
    <>
      <div className="header">
        <h1>Services</h1>
        <Link className="button" href="/services/new">Deploy</Link>
      </div>
      <ServicesTable services={services} />
    </>
  );
}
