-- Las mismas cinco tablas del dispositivo, más dueño, número de cambio y marca de borrado.
-- Sin claves foráneas: los registros pueden llegar en cualquier orden y las series sobreviven a su rutina.

-- Un solo contador para todas: cada dispositivo pide lo que cambió desde el último que vio.
create sequence sync_rev;

create table routines (
  owner_id text not null,
  id text not null,
  name text not null,
  format_version integer not null,
  duration_weeks integer,
  is_active boolean not null,
  activated_at timestamptz(3),
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index routines_rev on routines (owner_id, rev);

create table routine_days (
  owner_id text not null,
  id text not null,
  routine_id text not null,
  position integer not null,
  name text not null,
  title text,
  notice text,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index routine_days_rev on routine_days (owner_id, rev);

create table routine_items (
  owner_id text not null,
  id text not null,
  day_id text not null,
  position integer not null,
  block text not null,
  name text not null,
  sets integer not null,
  reps text not null,
  tempo text,
  target_load text,
  rest_seconds integer,
  group_key text,
  notes text,
  alternatives jsonb not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index routine_items_rev on routine_items (owner_id, rev);

create table sessions (
  owner_id text not null,
  id text not null,
  routine_id text not null,
  day_id text not null,
  started_at timestamptz(3) not null,
  finished_at timestamptz(3),
  heel_pain integer,
  knee_pain integer,
  notes text,
  overrides jsonb not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index sessions_rev on sessions (owner_id, rev);

create table set_logs (
  owner_id text not null,
  id text not null,
  session_id text not null,
  item_id text,
  exercise_name text not null,
  exercise_key text not null,
  set_number integer not null,
  weight_kg double precision,
  reps integer,
  duration_seconds integer,
  done_at timestamptz(3) not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index set_logs_rev on set_logs (owner_id, rev);

create index set_logs_exercise on set_logs (owner_id, exercise_key, done_at);
