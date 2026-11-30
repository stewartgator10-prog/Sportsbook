-- Bad Beat Club: optional accounts (Supabase Auth, email + password).
-- Guests keep working exactly as before: a seat (player id + secret) saved on the device.
-- A logged-in player's seats are also linked to their account, so logging in on any
-- browser brings every game back. The link table is private; seats are only ever handed
-- back to the account that owns them.

create table public.bbc_player_accounts (
  player_id uuid primary key references public.bbc_players(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  linked_at timestamptz not null default now()
);
create index bbc_player_accounts_user on public.bbc_player_accounts (user_id);
alter table public.bbc_player_accounts enable row level security;
revoke all on public.bbc_player_accounts from anon, authenticated;

-- Link seats this browser holds to the logged-in account. Each seat must come with its
-- secret; a seat already linked to another account is left alone.
create or replace function public.bbc_claim_seats(p_seats jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); s jsonb; v_n int := 0;
begin
  if v_uid is null then raise exception 'Log in first.'; end if;
  if p_seats is null or jsonb_typeof(p_seats) <> 'array' then return 0; end if;
  for s in select * from jsonb_array_elements(p_seats) limit 200 loop
    begin
      if exists (select 1 from bbc_player_secrets
                  where player_id = (s->>'player_id')::uuid and secret = (s->>'secret')::uuid) then
        insert into bbc_player_accounts (player_id, user_id) values ((s->>'player_id')::uuid, v_uid)
        on conflict (player_id) do nothing;
        if found then v_n := v_n + 1; end if;
      end if;
    exception when invalid_text_representation then
      null; -- a malformed seat: skip it
    end;
  end loop;
  return v_n;
end $$;

-- Every game this account has a seat in, newest first, with the seat's secret so this
-- browser can sit back down.
create or replace function public.bbc_my_seats()
returns table (code text, room_name text, status text, created_at timestamptz, ends_at timestamptz, closed_at timestamptz,
               player_id uuid, secret uuid, nickname text, avatar text, bankroll numeric, is_host boolean, won boolean)
language sql stable security definer set search_path = public as $$
  select r.code, r.name, r.status, r.created_at, r.ends_at, r.closed_at,
         p.id, s.secret, p.nickname, p.avatar, p.bankroll, p.is_host, r.winner_player_id = p.id
    from bbc_player_accounts a
    join bbc_players p on p.id = a.player_id
    join bbc_rooms r on r.id = p.room_id
    join bbc_player_secrets s on s.player_id = p.id
   where a.user_id = auth.uid()
   order by (r.status = 'open') desc, r.created_at desc
   limit 60;
$$;

revoke all on function public.bbc_claim_seats(jsonb), public.bbc_my_seats() from public, anon;
grant execute on function public.bbc_claim_seats(jsonb), public.bbc_my_seats() to authenticated;
