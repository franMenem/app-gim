-- The person picks the routine week: which one it is, from when the days count (to repeat it) and which one each
-- workout was done with. Without this data the app suggests one.
alter table routines add column current_week integer;
alter table routines add column week_cut_at timestamptz(3);
alter table sessions add column week integer;
