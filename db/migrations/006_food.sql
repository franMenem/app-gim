-- Comida: lo anotado, los alimentos propios y el objetivo de calorías. El `id` de un objetivo es su día.
-- Los números 004 y 005 son de otras funciones; las migraciones se aplican por nombre.

create table food_entries (
  owner_id text not null,
  id text not null,
  day text not null,
  meal text not null,
  food_id text not null,
  name text not null,
  grams double precision not null,
  kcal_per100 double precision not null,
  protein_per100 double precision,
  units double precision,
  unit_name text,
  measure text not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index food_entries_rev on food_entries (owner_id, rev);

create table custom_foods (
  owner_id text not null,
  id text not null,
  name text not null,
  basis text not null,
  kcal double precision not null,
  protein double precision,
  portion_grams double precision,
  measure text not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index custom_foods_rev on custom_foods (owner_id, rev);

create table calorie_goals (
  owner_id text not null,
  id text not null,
  day text not null,
  kcal double precision,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index calorie_goals_rev on calorie_goals (owner_id, rev);
