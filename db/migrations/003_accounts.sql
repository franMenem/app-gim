-- Cuentas con usuario y contraseña. El `id` de la cuenta es el `owner_id` de las tablas de entrenamiento.

create table accounts (
  id text primary key,
  username text not null,
  username_key text not null unique,
  password_hash text not null,
  is_owner boolean not null default false,
  session_version integer not null default 1,
  disabled_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index accounts_one_owner on accounts (is_owner) where is_owner;

-- Links de un solo uso: se guarda la huella del token, nunca el token.
create table account_links (
  token_hash text primary key,
  kind text not null check (kind in ('owner', 'invite', 'reset')),
  account_id text references accounts (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

create table login_attempts (
  id bigint generated always as identity primary key,
  username_key text not null,
  ip_hash text not null,
  at timestamptz not null default now()
);
create index login_attempts_username on login_attempts (username_key, at);
create index login_attempts_ip on login_attempts (ip_hash, at);
