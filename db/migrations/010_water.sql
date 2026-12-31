-- Water: each glass or bottle is a row, and the goal from a given day is another, with the day as `id`. The
-- `0001-01-01` row of `water_goals` holds only the sizes. 009 is left for supplements.

create table water_logs (
  owner_id text not null,
  id text not null,
  day text not null,
  ml double precision not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index water_logs_rev on water_logs (owner_id, rev);

create table water_goals (
  owner_id text not null,
  id text not null,
  day text not null,
  ml double precision,
  glass_ml double precision,
  bottle_ml double precision,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index water_goals_rev on water_goals (owner_id, rev);
