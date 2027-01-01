-- The profile: the person's injuries, bodyweight per day and which exercises count bodyweight.
-- This is health data: when a row is deleted, the server empties its content (see `server/sync/tables.py`).

create table injuries (
  owner_id text not null,
  id text not null,
  name text not null,
  is_active boolean not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index injuries_rev on injuries (owner_id, rev);

create table body_weights (
  owner_id text not null,
  id text not null,
  day text not null,
  kg double precision not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index body_weights_rev on body_weights (owner_id, rev);

create table bodyweight_exercises (
  owner_id text not null,
  id text not null,
  exercise_name text not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  rev bigint not null,
  deleted_at timestamptz(3),
  primary key (owner_id, id)
);
create index bodyweight_exercises_rev on bodyweight_exercises (owner_id, rev);

alter table sessions add column pains jsonb;
alter table exercise_maxes add column counts_body boolean;

-- Sessions that were already deleted still kept their scores.
update sessions set heel_pain = null, knee_pain = null where deleted_at is not null;
