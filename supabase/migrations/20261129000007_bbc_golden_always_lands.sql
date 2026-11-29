-- A Golden box always lands: with full slots it replaces the oldest held item.
create or replace function public.bbc_grant_item(p_player uuid, p_source text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_p bbc_players; v_n int; v_rank int; q numeric; v_held int; total numeric; r numeric; v_item text;
  items text[] := array['boost','jinx','freeze','shield','mulligan','swap','shell'];
  w numeric[]; v_old bbc_items; v_note text := '';
begin
  select * into v_p from bbc_players where id = p_player;
  select count(*) into v_held from bbc_items where player_id = p_player and status = 'held';
  if v_held >= 3 then
    if p_source <> 'golden' then return null; end if;
    select * into v_old from bbc_items where player_id = p_player and status = 'held' order by created_at limit 1 for update;
    update bbc_items set status = 'used', used_at = now() where id = v_old.id;
    v_note := ' (it replaced ' || bbc_item_name(v_old.item) || ')';
  end if;

  select count(*) into v_n from bbc_players where room_id = v_p.room_id;
  select count(*) into v_rank from bbc_players where room_id = v_p.room_id and bankroll > v_p.bankroll;
  q := case when v_n > 1 then v_rank::numeric / (v_n - 1) else 0 end;

  if p_source = 'golden' then
    w := array[35, 0, 0, 0, 0, case when v_n >= 2 then 25 else 0 end, case when v_n >= 2 then 40 else 0 end];
  elsif v_n < 2 then
    w := array[35, 0, 0, 35, 30, 0, 0];
  else
    w := array[20, 20, 15, 25 - 15 * q, 10 + 5 * q, 5 + 10 * q,
               case when v_n >= 3 and q >= 0.5 then 30 * q else 0 end];
  end if;
  select sum(x) into total from unnest(w) x;
  r := random() * total;
  for i in 1..7 loop
    r := r - w[i];
    if r <= 0 and w[i] > 0 then v_item := items[i]; exit; end if;
  end loop;
  v_item := coalesce(v_item, 'boost');

  insert into bbc_items (room_id, player_id, item, source) values (v_p.room_id, p_player, v_item, p_source);
  update bbc_players set last_drop_at = now() where id = p_player;
  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_p.room_id, 'item_drop', p_player,
          v_p.nickname || ' pulled ' || bbc_item_name(v_item) ||
          case when p_source = 'golden' then ' from a 🌟 Golden box!' || v_note else ' from an item box.' end,
          jsonb_build_object('item', v_item, 'source', p_source));
  return v_item;
end $$;

revoke all on function public.bbc_grant_item(uuid, text) from public, anon, authenticated;
