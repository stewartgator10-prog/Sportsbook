-- Bad Beat Club: two picks on the same player in one same-game parlay pay as the riskier one,
-- like a team's moneyline + spread ("no catches" already means "under 4.5 yards"). Mirrors
-- parlayDecimal in src/lib/format.js.
create or replace function public.bbc_parlay_decimal(p_legs jsonb) returns numeric
language plpgsql immutable set search_path = public as $$
declare
  g record; v_total numeric := 1; v_decs numeric[]; v_dec numeric; v_prod numeric;
  l jsonb; m jsonb; v_used int[]; i int; j int; n int; k int;
begin
  for g in
    select case when x->>'market' = 'prop' then 'm:' || (x->>'market_id') else 'g:' || (x->>'game_id') end as grp,
           jsonb_agg(x) as legs
      from jsonb_array_elements(coalesce(p_legs, '[]'::jsonb)) x
     group by 1
  loop
    v_decs := '{}'; v_used := '{}';
    n := jsonb_array_length(g.legs);
    for i in 0 .. n - 1 loop
      continue when i = any(v_used);
      l := g.legs->i;
      v_dec := bbc_am_to_dec((l->>'price')::int);
      for j in i + 1 .. n - 1 loop
        continue when j = any(v_used);
        m := g.legs->j;
        if (l->>'market') <> (m->>'market') and (
             ((l->>'selection') = (m->>'selection') and (l->>'market') in ('h2h', 'spreads') and (m->>'market') in ('h2h', 'spreads')) or
             ((l->>'market') like 'player\_%' and (m->>'market') like 'player\_%'
               and split_part(l->>'selection', '|', 1) = split_part(m->>'selection', '|', 1))) then
          v_dec := greatest(v_dec, bbc_am_to_dec((m->>'price')::int));
          v_used := v_used || j;
        end if;
      end loop;
      v_decs := v_decs || v_dec;
    end loop;
    v_prod := 1;
    foreach v_dec in array v_decs loop v_prod := v_prod * v_dec; end loop;
    k := coalesce(array_length(v_decs, 1), 0);
    if k > 1 and g.grp like 'g:%' then
      v_prod := greatest((select max(d) from unnest(v_decs) d), 1 + (v_prod - 1) * power(0.9, k - 1));
    end if;
    v_total := v_total * v_prod;
  end loop;
  return round(v_total, 6);
end $$;
