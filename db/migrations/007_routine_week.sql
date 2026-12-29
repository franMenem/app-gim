-- La semana de la rutina la elige la persona: cuál es y cuándo empezó. Sin elegir, la app usa la 1.
alter table routines add column current_week integer;
alter table routines add column week_started_at timestamptz(3);
