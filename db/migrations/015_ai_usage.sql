-- El gasto de IA: una fila por llamada, en millonésimas de dólar. No se sincroniza al teléfono y no tiene contenido.
-- Al borrar una cuenta las filas quedan, sin decir de quién eran: el tope del mes las sigue contando.
create table ai_usage (
  id bigint generated always as identity primary key,
  owner_id text,
  feature text not null,
  month text not null,
  model text not null,
  cost_micro_usd bigint not null,
  state text not null check (state in ('reserved', 'settled', 'released')),
  created_at timestamptz(3) not null default now()
);
create index ai_usage_month on ai_usage (month, feature);
