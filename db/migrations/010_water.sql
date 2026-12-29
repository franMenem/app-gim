-- Agua: cada vaso o botella es una fila, y el objetivo desde un día es otra con el día como `id`. La fila
-- `0001-01-01` de `water_goals` lleva solo los tamaños. La 009 queda para los suplementos.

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
