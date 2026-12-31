-- Several times per reminder and the supplement count: two tables that sync and, server-only, the stock notices.
-- The new columns of `reminder_logs` stay empty in what an earlier version marks.

create table reminder_plans (
  owner_id text not null,
  id text not null,
  main_slot text not null,
  main_time text not null,
  more_times jsonb not null,
  removed_times jsonb,
  unit text,
  dose double precision,
  warn_days integer,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index reminder_plans_rev on reminder_plans (owner_id, rev);

create table stock_events (
  owner_id text not null,
  id text not null,
  reminder_id text not null,
  kind text not null,
  amount double precision not null,
  unit text not null,
  day text not null,
  happened_at timestamptz(3) not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index stock_events_rev on stock_events (owner_id, rev);

alter table reminder_logs add column amount double precision;
alter table reminder_logs add column day_times integer;

-- The key is what prevents notifying twice for the same container.
create table stock_notices (
  owner_id text not null references accounts (id) on delete cascade,
  reminder_id text not null,
  container text not null,
  due_at timestamptz not null,
  state text not null check (state in ('pending', 'sending', 'sent', 'skipped')),
  queued_at timestamptz,
  claimed_at timestamptz,
  primary key (owner_id, reminder_id, container)
);
create index stock_notices_unfinished on stock_notices (due_at) where state in ('pending', 'sending');
