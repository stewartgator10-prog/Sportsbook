-- Stale pregame lines: 3 hours, or 7 hours for games more than 2 days out (The Odds API now
-- refreshes those every 6 hours to save credits; a game it stops listing locks right away).
do $patch$
declare
  v_def text := pg_get_functiondef('public.bbc_place_bet(uuid,uuid,numeric,jsonb)'::regprocedure);
  v_old text := E'(v_game.odds_updated_at is null or v_game.odds_updated_at < now() - interval ''3 hours'')';
  v_new text := E'(v_game.odds_updated_at is null or v_game.odds_updated_at < now() - case when v_game.commence_time > now() + interval ''2 days'' then interval ''7 hours'' else interval ''3 hours'' end)';
  -- an earlier draft of this patch used 12 hours for far games: move it to 7
  v_draft text := replace(v_new, E'''7 hours''', E'''12 hours''');
begin
  if position(v_new in v_def) > 0 then return; end if; -- already applied
  if position(v_draft in v_def) > 0 then v_old := v_draft; end if;
  if position(v_old in v_def) = 0 then raise exception 'bbc_place_bet: stale check not found'; end if;
  execute replace(v_def, v_old, v_new);
end
$patch$;
