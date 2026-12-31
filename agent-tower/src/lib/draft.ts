import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { Company } from "./schema";

/** Plain shape for the model to fill; checked afterwards with the full CompanySchema. */
const DraftPerson = z.object({ name: z.string(), role: z.string(), expertise: z.string() });
const DraftSchema = z.object({
  id: z.string().describe("lowercase id with dashes, e.g. mina-coffee-house"),
  name: z.string(),
  description: z.string().describe("one sentence on what the company does"),
  departments: z
    .array(
      z.object({
        id: z.string().describe("short lowercase id, e.g. ops"),
        name: z.string(),
        color: z.string().describe("hex colour like #3a86ff"),
        head: DraftPerson,
        staff: z.array(DraftPerson).describe("4 to 7 specialists"),
        projects: z.array(z.string()),
        tasks: z.array(z.string()).describe("5 short sample tasks for this department"),
      }),
    )
    .describe("3 to 8 departments, not counting the executive suite"),
  processes: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      steps: z.array(
        z.object({
          owner: z.string().describe("department id + seat number; head is 0, first specialist 1. Executive suite: exec0 is the CEO, exec1 the Vice CEO, exec2 the chief of staff"),
          action: z.string(),
          handover: z.string(),
          approval: z.boolean().describe("true when the CEO must approve before anything leaves the company"),
        }),
      ),
    }),
  ),
});

const PALETTE = ["#3a86ff", "#c2417f", "#8b5cf6", "#f2a541", "#e4572e", "#2a9d8f", "#6a994e", "#7b8fa6"];

function withExecutive(d: z.infer<typeof DraftSchema>, ceo: string, viceName = "Aria"): Company {
  const depts = d.departments.slice(0, 8);
  return {
    id: d.id.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "new-company",
    name: d.name,
    description: d.description,
    ceo,
    viceCeoId: "exec1",
    budgets: { agentUsdPerDay: 2, companyUsdPerDay: 20 },
    departments: [
      {
        id: "exec",
        floor: depts.length + 1,
        name: "Executive suite",
        color: "#ff5c8a",
        head: { name: ceo, role: "CEO and founder", expertise: "Vision, final approvals, money decisions", isCeo: true },
        staff: [
          { name: viceName, role: "Vice CEO", expertise: "Runs the company day to day, hires every agent, weekly reviews" },
          { name: "Nora", role: "Chief of staff", expertise: "Inbox, calendar, daily briefing, meeting notes" },
        ],
        projects: ["Company strategy", "Agent hiring", "Weekly CEO review"],
        tasks: ["Preparing the CEO brief", "Reviewing the hiring plan", "Setting weekly priorities"],
      },
      ...depts.map((x, i) => ({
        id: x.id.toLowerCase().replace(/[^a-z0-9-]+/g, "-") || `dept${i}`,
        floor: depts.length - i,
        name: x.name,
        color: /^#[0-9a-fA-F]{6}$/.test(x.color) ? x.color : PALETTE[i % PALETTE.length],
        head: x.head,
        staff: x.staff.slice(0, 7),
        projects: x.projects,
        tasks: x.tasks,
      })),
    ],
    processes: d.processes,
    rhythm: [
      { when: "Every morning", what: "The chief of staff writes your brief" },
      { when: "Every Friday", what: "The Vice CEO sends one weekly report from every floor" },
      { when: "Every month", what: "Each department head reviews their numbers" },
    ],
  };
}

/** Drafts a company.json from a plain description. Live: asks Claude. Otherwise: a starter template. */
export async function draftCompany(description: string, ceo: string, live: boolean): Promise<Company> {
  if (!live) {
    const name = description.split(/[.\n]/)[0].slice(0, 60).trim() || "New company";
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    const mk = (dept: string, title: string, staff: [string, string, string][]) => ({
      id: dept,
      name: title,
      color: "",
      head: { name: staff[0][0], role: `Head of ${title}`, expertise: staff[0][2] },
      staff: staff.slice(1).map(([n, r, e]) => ({ name: n, role: r, expertise: e })),
      projects: [`${title} plan`],
      tasks: [`Planning ${title.toLowerCase()} work`, "Writing a status update", "Reviewing a draft"],
    });
    return withExecutive(
      {
        id,
        name,
        description,
        departments: [
          mk("product", "Product", [["Leo", "", "Product strategy"], ["Priya", "Product manager", "Specs and research"], ["Mateo", "Engineer", "Building and shipping"], ["Iris", "Designer", "Design and UX"]]),
          mk("growth", "Marketing", [["Sofia", "", "Brand and growth"], ["Ben", "Social media manager", "Posts and community"], ["Chloe", "Newsletter editor", "Email"], ["Arjun", "SEO analyst", "Search and AI visibility"]]),
          mk("ops", "Operations and Finance", [["Tariq", "", "Processes and money"], ["Paul", "Bookkeeper", "Books and receipts"], ["Faith", "Legal counsel", "Contracts"], ["Liam", "Support", "Customer email"]]),
        ],
        processes: [
          {
            id: "cmd",
            name: "How a goal becomes work",
            description: "The chain every task follows.",
            steps: [
              { owner: "exec0", action: "Sets a goal", handover: "Goal", approval: false },
              { owner: "exec1", action: "Splits it into department tasks", handover: "Task list", approval: false },
              { owner: "product0", action: "Assigns the work", handover: "Brief", approval: false },
              { owner: "product1", action: "Does the work", handover: "Draft", approval: false },
              { owner: "product0", action: "Reviews it", handover: "Reviewed result", approval: false },
              { owner: "exec0", action: "Approves anything that goes outside", handover: "Go or no-go", approval: true },
            ],
          },
        ],
      },
      ceo,
    );
  }
  const client = new Anthropic();
  const res = await client.messages.parse({
    model: process.env.LEADER_MODEL || "claude-opus-5-6",
    max_tokens: 16000,
    output_config: { effort: "high", format: zodOutputFormat(DraftSchema) },
    system:
      "You design small companies run by AI agents. Group the work described into 3 to 8 departments with a head and 4 to 7 specialists each, using short invented first names. Write 4 to 8 processes that show how work moves step by step between people, and mark every step where the human CEO must approve something that leaves the company. Use only facts from the description; leave out anything personal.",
    messages: [{ role: "user", content: `CEO: ${ceo}\n\nDescription of the business and its projects:\n${description}` }],
  });
  if (res.stop_reason !== "end_turn" || !res.parsed_output) throw new Error(`No usable draft (stop reason: ${res.stop_reason})`);
  return withExecutive(res.parsed_output, ceo);
}
