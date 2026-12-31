-- One row per company holding its whole runtime state as JSON.
create table if not exists company_state (
  company_id text primary key,
  state jsonb not null,
  updated_at timestamptz not null default now()
);
-- Only the server (service role key) reads and writes this table.
alter table company_state enable row level security;
