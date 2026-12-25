-- ------------------------------------------------------------------
-- The tables of Plaque. They are created when the server starts.
--
--   players        one row for each account
--   matches        one row for each finished online match
--   rounds         the two rounds of a match
--   match_players  who played, on which team, and how well
--   solo_runs      finished solo games of players with an account
-- ------------------------------------------------------------------

create table if not exists players (
  id            bigint generated always as identity primary key,
  google_id     text not null unique,
  nickname      text,
  settings      jsonb not null default '{}',
  left_main     boolean not null default false,       -- unlocked the hardest level
  created_at    timestamptz not null default now(),
  last_seen     timestamptz not null default now()
);
create unique index if not exists players_nickname on players (lower(nickname));

create table if not exists matches (
  id            bigint generated always as identity primary key,
  room_code     text not null,
  team_size     smallint not null check (team_size between 1 and 3),
  level         smallint not null check (level between 0 and 3),
  winner        text not null check (winner in ('a', 'b', 'draw')),
  counted       boolean not null,                     -- false if somebody left
  seconds       integer not null,
  played_at     timestamptz not null default now()
);

create table if not exists rounds (
  match_id      bigint not null references matches (id) on delete cascade,
  round         smallint not null check (round in (1, 2)),
  angel_team    text not null check (angel_team in ('a', 'b')),
  held          boolean not null,                     -- did the Angels keep the artery open?
  cap_left      smallint not null,
  blockage      real not null,
  lasted        real not null,                        -- seconds of Phase 2
  primary key (match_id, round)
);

create table if not exists match_players (
  id            bigint generated always as identity primary key,
  match_id      bigint not null references matches (id) on delete cascade,
  player_id     bigint references players (id) on delete set null,   -- empty for guests and robots
  name          text not null,
  team          text not null check (team in ('a', 'b')),
  robot         boolean not null default false,
  left_early    boolean not null default false,
  kills         integer not null default 0,
  strands_cut   integer not null default 0,
  strands_spun  integer not null default 0,
  takedowns     integer not null default 0,
  knockouts     integer not null default 0,
  cap_damage    integer not null default 0
);
create index if not exists match_players_player on match_players (player_id);
create index if not exists match_players_match on match_players (match_id);

create table if not exists solo_runs (
  id            bigint generated always as identity primary key,
  player_id     bigint not null references players (id) on delete cascade,
  level         smallint not null check (level between 0 and 3),
  held          boolean not null,
  cap_left      smallint not null check (cap_left between 0 and 100),
  blockage      real not null check (blockage between 0 and 100),
  kills         integer not null,
  strands_cut   integer not null,
  knockouts     integer not null,
  played_at     timestamptz not null default now()
);
create index if not exists solo_runs_best on solo_runs (level, held, blockage);
