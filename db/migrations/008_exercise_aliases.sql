-- Renaming an exercise: an alias "this name is now this other one". The `id` is the key of the old name.
-- No set or 1RM is rewritten.

create table exercise_aliases (
  owner_id text not null,
  id text not null,
  from_name text not null,
  to_name text not null,
  renamed_at timestamptz(3) not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index exercise_aliases_rev on exercise_aliases (owner_id, rev);
