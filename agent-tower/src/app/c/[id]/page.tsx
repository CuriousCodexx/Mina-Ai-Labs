import { notFound } from "next/navigation";
import TowerView from "@/components/TowerView";
import { getCompany } from "@/lib/companies";
import { liveAvailable } from "@/lib/live";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const company = await getCompany(id);
  if (!company) notFound();
  const state = await getStore().load(id);
  return <TowerView company={company} state={{ ...state, liveAvailable: liveAvailable() }} />;
}
