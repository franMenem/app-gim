-- Identifier of this database. If the app remembers another (the database was emptied or rebuilt), the server asks it
-- to upload everything again; also when it sees a cursor it never handed out (it went back to an earlier point), and
-- then it changes the identifier.
create table server_identity (
  only_one boolean primary key default true check (only_one),
  id text not null
);
insert into server_identity (id) values (gen_random_uuid()::text);
