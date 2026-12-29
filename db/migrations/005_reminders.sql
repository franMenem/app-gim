-- Avisos: dos tablas que se sincronizan como las de `001_sync.sql` y dos que son solo del servidor.

create table reminders (
  owner_id text not null,
  id text not null,
  name text not null,
  time_of_day text not null,
  days jsonb not null,
  is_active boolean not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index reminders_rev on reminders (owner_id, rev);

create table reminder_logs (
  owner_id text not null,
  id text not null,
  reminder_id text not null,
  name text not null,
  day text not null,
  taken_at timestamptz(3) not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index reminder_logs_rev on reminder_logs (owner_id, rev);

create table push_devices (
  id bigint generated always as identity primary key,
  owner_id text not null references accounts (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  timezone text not null,
  origin text not null,
  session_version integer not null,
  seen_at timestamptz not null default now(),
  tested_at timestamptz,
  gone_at timestamptz
);
create index push_devices_owner on push_devices (owner_id);

-- La clave es lo que impide que un aviso suene dos veces.
create table reminder_sends (
  device_id bigint not null references push_devices (id) on delete cascade,
  reminder_id text not null,
  day text not null,
  time_of_day text not null,
  due_at timestamptz not null,
  state text not null check (state in ('pending', 'sending', 'sent', 'skipped')),
  queued_at timestamptz,
  claimed_at timestamptz,
  primary key (device_id, reminder_id, day, time_of_day)
);
create index reminder_sends_unfinished on reminder_sends (due_at) where state in ('pending', 'sending');
