-- La semana de la rutina la elige la persona: cuál es, desde cuándo cuentan los días (para repetirla) y con cuál se hizo
-- cada entrenamiento. Sin estos datos la app propone una.
alter table routines add column current_week integer;
alter table routines add column week_cut_at timestamptz(3);
alter table sessions add column week integer;
