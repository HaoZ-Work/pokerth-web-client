BEGIN;
CREATE TABLE IF NOT EXISTS training_hand (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_key text NOT NULL CHECK (length(session_key) BETWEEN 1 AND 64),
  game_no int NOT NULL CHECK (game_no > 0),
  hand_no int NOT NULL CHECK (hand_no > 0),
  played_at timestamptz NOT NULL,
  source text NOT NULL CHECK (source IN ('live','pdb')),
  hero text NOT NULL CHECK (length(hero) BETWEEN 1 AND 128),
  players smallint NOT NULL CHECK (players BETWEEN 2 AND 10),
  position text NOT NULL,
  big_blind int NOT NULL CHECK (big_blind > 0),
  net bigint,
  vpip boolean NOT NULL,
  pfr boolean NOT NULL CHECK (NOT pfr OR vpip),
  won boolean NOT NULL,
  showdown boolean NOT NULL,
  raises int NOT NULL CHECK (raises >= 0),
  calls int NOT NULL CHECK (calls >= 0),
  all_in boolean NOT NULL,
  place smallint CHECK (place BETWEEN 1 AND 10),
  record jsonb NOT NULL CHECK (jsonb_typeof(record->'actions') = 'array' AND record ? 'actions'),
  UNIQUE(session_key, game_no, hand_no)
);
CREATE INDEX IF NOT EXISTS training_recency ON training_hand(played_at DESC, hand_no DESC);
CREATE INDEX IF NOT EXISTS training_hero ON training_hand(hero,players);
COMMIT;
