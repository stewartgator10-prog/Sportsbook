-- ESPN odds backup: games first created from ESPN remember The Odds API's event id once it's
-- back, and a pregame line that hasn't been refreshed in 3 hours can't be bet (the board shows
-- it as "lines updating"). Live legs have their own freshness checks.
alter table public.bbc_games add column if not exists odds_api_id text;

do $patch$
declare
  v_def text := pg_get_functiondef('public.bbc_place_bet(uuid,uuid,numeric,jsonb)'::regprocedure);
  v_anchor text := E'      elsif v_mkt in (''h2h'', ''spreads'', ''totals'') then\n';
  v_add text := E'        if not v_live and not v_game.is_demo and (v_game.odds_updated_at is null or v_game.odds_updated_at < now() - interval ''3 hours'') then\n'
             || E'          raise exception ''The lines for % are being refreshed. Try again in a minute.'', v_event;\n'
             || E'        end if;\n';
begin
  if position(v_add in v_def) > 0 then return; end if; -- already applied
  if position(v_anchor in v_def) = 0 then raise exception 'bbc_place_bet: anchor not found'; end if;
  execute replace(v_def, v_anchor, v_anchor || v_add);
end
$patch$;
