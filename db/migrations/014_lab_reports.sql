-- Lab reports: one row per report, with its results inside. Owner account only.
-- This is health data: when a row is deleted, the server empties its content (see `server/sync/tables.py`), which is
-- why those columns allow `null`.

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
