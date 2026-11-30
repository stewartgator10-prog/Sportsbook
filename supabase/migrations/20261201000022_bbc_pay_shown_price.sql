-- Bad Beat Club: a parlay pays the price printed on the ticket. The combined decimal used to be
-- kept unrounded (+732 shown, 208.12 paid on 25 instead of 208.00); now multi-leg tickets lock
-- in the decimal of the American price they show, and a ticket whose legs all win pays exactly that.
-- (bbc_am_to_dec already exists from the core functions.)
do $$
declare f text; g text;
begin
  f := pg_get_functiondef('public.bbc_place_bet(uuid, uuid, numeric, jsonb)'::regprocedure);
  g := replace(f, '  v_payout := round(p_stake * v_dec, 2);',
                  '  if v_n > 1 then v_dec := bbc_am_to_dec(v_am); end if; -- pay the price on the ticket' || chr(10) ||
                  '  v_payout := round(p_stake * v_dec, 2);');
  if g = f then raise exception 'bbc_place_bet did not match; patch not applied'; end if;
  execute g;

  f := pg_get_functiondef('public.bbc_settle_bet(uuid)'::regprocedure);
  g := replace(f, '    v_status := ''won'';',
                  '    if v_won = v_n and v_n > 1 then v_dec := v_bet.decimal_odds; end if; -- every leg hit: the ticket''s own price' || chr(10) ||
                  '    v_status := ''won'';');
  if g = f then raise exception 'bbc_settle_bet did not match; patch not applied'; end if;
  execute g;
end $$;

