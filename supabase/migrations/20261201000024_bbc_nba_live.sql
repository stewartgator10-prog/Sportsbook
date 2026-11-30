-- Bad Beat Club: live betting on NBA games too (60-second windows; a leg is voided when the
-- margin swings 4+ or 6+ points go up between its price and the bet; see netlify/lib/live.mjs).
create or replace function public.bbc_live_sport(p_sport text) returns boolean
language sql immutable as $$ select p_sport in ('americanfootball_nfl', 'americanfootball_ncaaf', 'basketball_nba') $$;

do $$
declare f text; g text;
begin
  f := pg_get_functiondef('public.bbc_open_live_window(uuid, uuid, text)'::regprocedure);
  g := replace(f, 'Live betting is NFL and college football only for now.', 'Live betting is NFL, college football and NBA only for now.');
  if g <> f then execute g; end if;
end $$;
