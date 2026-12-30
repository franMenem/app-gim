-- Los análisis de laboratorio: una fila por análisis, con sus resultados adentro. Solo la cuenta dueña.
-- Son datos de salud: al borrar una fila, el servidor vacía su contenido (ver `server/sync/tables.py`), y por eso esas
-- columnas admiten `null`.

create table lab_reports (
  owner_id text not null,
  id text not null,
  day text,
  lab text,
  note text,
  source text,
  results jsonb,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index lab_reports_rev on lab_reports (owner_id, rev);
