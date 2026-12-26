-- Identificador de esta base. Si la app recuerda otro (la base se vació o se rehizo), el servidor le pide que vuelva
-- a subir todo; también cuando ve un cursor que no entregó (volvió a un punto anterior), y ahí lo cambia.
create table server_identity (
  only_one boolean primary key default true check (only_one),
  id text not null
);
insert into server_identity (id) values (gen_random_uuid()::text);
