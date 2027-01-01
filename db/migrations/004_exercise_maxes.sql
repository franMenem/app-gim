-- The 1RMs: one row for each one entered. The one with the newest `set_at` counts; the app resolves that.
create table exercise_maxes (
  owner_id text not null,
  id text not null,
  exercise_name text not null,
  exercise_key text not null,
  weight_kg double precision not null,
  source text not null,
  set_at timestamptz(3) not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index exercise_maxes_rev on exercise_maxes (owner_id, rev);
