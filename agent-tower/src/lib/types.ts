/** Runtime state of one company: hires, goals, tasks, activity and spend. */

export type Mode = "simulation" | "live";

export type TaskStatus = "todo" | "doing" | "review" | "waiting_ceo" | "done" | "blocked";

export interface TaskNote {
  at: string;
  by: string; // person id, or "ceo"
  text: string;
}

export interface Task {
  id: string;
  goalId: string;
  title: string;
  brief: string;
  deptId: string;
  /** Person id who holds the task now. */
  owner: string;
  status: TaskStatus;
  /** Sends, posts, publishes, payments: anything that leaves the company. */
  external: boolean;
  output?: string;
  attempts: number;
  notes: TaskNote[];
  createdAt: string;
  updatedAt: string;
}

export interface Goal {
  id: string;
  text: string;
  status: "new" | "planned";
  createdAt: string;
}

export type EventKind = "hire" | "goal" | "plan" | "assign" | "work" | "handoff" | "review" | "approval" | "decision" | "budget" | "info";

export interface ActivityEvent {
  id: number;
  at: string;
  kind: EventKind;
  /** Person id who acted. */
  from: string;
  /** Person id the work went to, if any. */
  to?: string;
  text: string;
  taskId?: string;
}

export interface Spend {
  day: string; // YYYY-MM-DD (server local date)
  usd: number;
  inputTokens: number;
  outputTokens: number;
}

export interface CompanyState {
  companyId: string;
  mode: Mode;
  /** How many seats of the hiring queue are filled. */
  hired: number;
  goals: Goal[];
  tasks: Task[];
  events: ActivityEvent[];
  nextEventId: number;
  /** Spend per person id for the current day. */
  spend: Record<string, Spend>;
}

export function emptyState(companyId: string, hired = 0): CompanyState {
  return { companyId, mode: "simulation", hired, goals: [], tasks: [], events: [], nextEventId: 1, spend: {} };
}
