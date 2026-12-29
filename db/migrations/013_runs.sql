-- Las carreras: seguidas o por pasadas.

create table runs (
  owner_id text not null,
  id text not null,
  day text not null,
  name text not null,
  distance_meters integer,
  duration_seconds integer,
  intervals jsonb,
  rest_seconds integer,
  notes text,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index runs_rev on runs (owner_id, rev);
