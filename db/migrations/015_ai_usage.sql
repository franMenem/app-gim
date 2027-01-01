-- AI spend: one row per call, in millionths of a dollar. It is not synced to the phone and holds no content.
-- When an account is deleted the rows stay, without saying whose they were: the monthly cap keeps counting them.
create table ai_usage (
  id bigint generated always as identity primary key,
  owner_id text,
  feature text not null,
  month text not null,
  model text not null,
  cost_micro_usd bigint not null,
  state text not null check (state in ('reserved', 'settled', 'released')),
  created_at timestamptz(3) not null default now()
);
create index ai_usage_month on ai_usage (month, feature);
