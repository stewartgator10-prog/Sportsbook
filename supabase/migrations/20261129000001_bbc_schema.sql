-- Bad Beat Club — play-money sportsbook for friend groups.
-- All tables are prefixed bbc_ so they can live alongside other projects.
-- Clients (anon key) can READ room data; every WRITE goes through a
-- SECURITY DEFINER function that checks the player's secret and the rules.

-- ─────────────────────────────── tables ───────────────────────────────

create table public.bbc_rooms (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  name             text not null check (char_length(name) between 1 and 60),
  status           text not null default 'open' check (status in ('open','closed')),
  starting_bank    numeric(12,2) not null default 1000 check (starting_bank between 100 and 1000000),
  sports           text[] not null default '{}',
  host_player_id   uuid,
  winner_player_id uuid,
  created_at       timestamptz not null default now(),
  closed_at        timestamptz
);

create table public.bbc_players (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid not null references public.bbc_rooms(id) on delete cascade,
  nickname   text not null check (char_length(nickname) between 1 and 20),
  avatar     text not null default '🎲',
  bankroll   numeric(12,2) not null check (bankroll >= 0),
  is_host    boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index bbc_players_room_nick on public.bbc_players (room_id, lower(nickname));
create index bbc_players_room on public.bbc_players (room_id);

-- Secrets live in their own table with no read access for clients.
create table public.bbc_player_secrets (
  player_id uuid primary key references public.bbc_players(id) on delete cascade,
  secret    uuid not null default gen_random_uuid()
);

-- Shared odds/scores cache (global, not per room).
create table public.bbc_games (
  id                text primary key,
  sport_key         text not null,
  sport_title       text not null,
  commence_time     timestamptz not null,
  home_team         text not null,
  away_team         text not null,
  odds              jsonb not null default '{}'::jsonb,
  bookmaker         text,
  home_score        int,
  away_score        int,
  completed         boolean not null default false,
  is_demo           boolean not null default false,
  odds_updated_at   timestamptz,
  scores_updated_at timestamptz
);
create index bbc_games_sport_time on public.bbc_games (sport_key, commence_time);

create table public.bbc_sport_sync (
  sport_key        text primary key,
  odds_synced_at   timestamptz,
  scores_synced_at timestamptz,
  last_error       text
);

-- Props: AI-generated or host-made custom bets, scoped to a room.
create table public.bbc_markets (
  id             uuid primary key default gen_random_uuid(),
  room_id        uuid not null references public.bbc_rooms(id) on delete cascade,
  game_id        text references public.bbc_games(id) on delete set null,
  title          text not null check (char_length(title) between 3 and 140),
  source         text not null check (source in ('ai','host')),
  options        jsonb not null,  -- [{ "key": "a", "label": "Yes", "price": 150 }]
  status         text not null default 'open' check (status in ('open','locked','settled','void')),
  winning_option text,
  locks_at       timestamptz,
  created_by     uuid references public.bbc_players(id) on delete set null,
  created_at     timestamptz not null default now(),
  settled_at     timestamptz
);
create index bbc_markets_room on public.bbc_markets (room_id);

create table public.bbc_bets (
  id               uuid primary key default gen_random_uuid(),
  room_id          uuid not null references public.bbc_rooms(id) on delete cascade,
  player_id        uuid not null references public.bbc_players(id) on delete cascade,
  stake            numeric(12,2) not null check (stake > 0),
  decimal_odds     numeric(16,6) not null,
  american_odds    int not null,
  potential_payout numeric(14,2) not null,
  status           text not null default 'pending' check (status in ('pending','won','lost','push','void')),
  payout           numeric(14,2),
  bad_beat         boolean not null default false,
  created_at       timestamptz not null default now(),
  settled_at       timestamptz
);
create index bbc_bets_room on public.bbc_bets (room_id);
create index bbc_bets_player on public.bbc_bets (player_id);

create table public.bbc_bet_legs (
  id            uuid primary key default gen_random_uuid(),
  bet_id        uuid not null references public.bbc_bets(id) on delete cascade,
  room_id       uuid not null references public.bbc_rooms(id) on delete cascade,
  game_id       text references public.bbc_games(id) on delete set null,
  market_id     uuid references public.bbc_markets(id) on delete set null,
  market        text not null check (market in ('h2h','spreads','totals','prop')),
  selection     text not null,
  point         numeric(7,1),
  american_odds int not null,
  label         text not null,
  event_label   text not null,
  status        text not null default 'pending' check (status in ('pending','won','lost','push','void')),
  graded_by     text check (graded_by in ('auto','host')),
  graded_at     timestamptz
);
create index bbc_bet_legs_bet on public.bbc_bet_legs (bet_id);
create index bbc_bet_legs_room on public.bbc_bet_legs (room_id);
create index bbc_bet_legs_pending_game on public.bbc_bet_legs (game_id) where status = 'pending';

create table public.bbc_reactions (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid not null references public.bbc_rooms(id) on delete cascade,
  bet_id     uuid not null references public.bbc_bets(id) on delete cascade,
  player_id  uuid not null references public.bbc_players(id) on delete cascade,
  emoji      text not null,
  created_at timestamptz not null default now(),
  unique (bet_id, player_id, emoji)
);
create index bbc_reactions_room on public.bbc_reactions (room_id);

-- The live feed.
create table public.bbc_events (
  id         bigint generated always as identity primary key,
  room_id    uuid not null references public.bbc_rooms(id) on delete cascade,
  kind       text not null,
  player_id  uuid references public.bbc_players(id) on delete set null,
  bet_id     uuid references public.bbc_bets(id) on delete set null,
  message    text not null,
  payload    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index bbc_events_room on public.bbc_events (room_id, id desc);

-- ─────────────────────────────── security ─────────────────────────────

alter table public.bbc_rooms          enable row level security;
alter table public.bbc_players        enable row level security;
alter table public.bbc_player_secrets enable row level security;
alter table public.bbc_games          enable row level security;
alter table public.bbc_sport_sync     enable row level security;
alter table public.bbc_markets        enable row level security;
alter table public.bbc_bets           enable row level security;
alter table public.bbc_bet_legs       enable row level security;
alter table public.bbc_reactions      enable row level security;
alter table public.bbc_events         enable row level security;

-- Read-only for clients. No insert/update/delete policies exist, so direct writes are denied.
create policy "bbc read rooms"     on public.bbc_rooms     for select to anon, authenticated using (true);
create policy "bbc read players"   on public.bbc_players   for select to anon, authenticated using (true);
create policy "bbc read games"     on public.bbc_games     for select to anon, authenticated using (true);
create policy "bbc read markets"   on public.bbc_markets   for select to anon, authenticated using (true);
create policy "bbc read bets"      on public.bbc_bets      for select to anon, authenticated using (true);
create policy "bbc read legs"      on public.bbc_bet_legs  for select to anon, authenticated using (true);
create policy "bbc read reactions" on public.bbc_reactions for select to anon, authenticated using (true);
create policy "bbc read events"    on public.bbc_events    for select to anon, authenticated using (true);
-- bbc_player_secrets and bbc_sport_sync: no policies → invisible to clients.

revoke insert, update, delete, truncate on
  public.bbc_rooms, public.bbc_players, public.bbc_player_secrets, public.bbc_games,
  public.bbc_sport_sync, public.bbc_markets, public.bbc_bets, public.bbc_bet_legs,
  public.bbc_reactions, public.bbc_events
from anon, authenticated;
revoke select on public.bbc_player_secrets, public.bbc_sport_sync from anon, authenticated;

-- Realtime
alter publication supabase_realtime add table
  public.bbc_rooms, public.bbc_players, public.bbc_markets, public.bbc_bets,
  public.bbc_bet_legs, public.bbc_reactions, public.bbc_events, public.bbc_games;
