import Link from "next/link";
import AddCompany from "@/components/AddCompany";
import { listCompanies } from "@/lib/companies";
import { liveAvailable } from "@/lib/live";

export const dynamic = "force-dynamic";

export default async function Home() {
  const companies = await listCompanies();
  return (
    <>
      <header>
        <div>
          <h1>Agent Tower</h1>
          <p>Each company is a building. Each floor is a department of AI agents, hired one by one by the Vice CEO. Nothing leaves a company without the CEO&apos;s approval.</p>
        </div>
      </header>
      <section>
        <h2>Your companies</h2>
        <div className="companies">
          {companies.map((c) => {
            const seats = c.departments.reduce((n, d) => n + 1 + d.staff.length, 0);
            return (
              <Link key={c.id} href={`/c/${c.id}`}>
                <b>{c.name}</b>
                <small>{c.departments.length} floors · {seats} seats · CEO {c.ceo}</small>
                <span>{c.description}</span>
              </Link>
            );
          })}
          {!companies.length && <p className="small">No companies yet. Add one below.</p>}
        </div>
        <AddCompany live={liveAvailable()} />
      </section>
    </>
  );
}
