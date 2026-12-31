-- The diet (one day type per row), its guidelines and what is logged without an amount.

create table diet_days (
  owner_id text not null,
  id text not null,
  name text not null,
  position integer not null,
  weekdays jsonb not null,
  meals jsonb not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index diet_days_rev on diet_days (owner_id, rev);

create table diet_notes (
  owner_id text not null,
  id text not null,
  text text not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index diet_notes_rev on diet_notes (owner_id, rev);

create table food_marks (
  owner_id text not null,
  id text not null,
  day text not null,
  meal text not null,
  name text not null,
  item_id text not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index food_marks_rev on food_marks (owner_id, rev);
