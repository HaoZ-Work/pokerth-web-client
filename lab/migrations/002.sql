BEGIN;
CREATE TABLE IF NOT EXISTS bankroll (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hero text NOT NULL CHECK (length(hero) BETWEEN 1 AND 128),
  opening bigint NOT NULL CHECK (opening > 0),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  review text,
  CHECK ((closed_at IS NULL) = (review IS NULL)),
  CHECK (review IS NULL OR review ~ '[^[:space:]]')
);
CREATE UNIQUE INDEX IF NOT EXISTS bankroll_open_hero ON bankroll(hero) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS sitting (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bankroll_id bigint NOT NULL REFERENCES bankroll(id),
  kind text NOT NULL CHECK (kind IN ('cash', 'sng')),
  small_blind integer NOT NULL CHECK (small_blind > 0),
  players smallint NOT NULL CHECK (players BETWEEN 2 AND 10),
  stop_loss bigint,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  close_reason text CHECK (close_reason IN ('left', 'finished', 'forced')),
  request_key uuid NOT NULL UNIQUE,
  prize bigint CHECK (prize >= 0),
  place smallint CHECK (place BETWEEN 1 AND players),
  -- A table can have started even if its first hand has yet to reach the archive.
  started_at timestamptz,
  CHECK ((kind = 'cash' AND stop_loss IS NOT NULL AND stop_loss > 0) OR (kind = 'sng' AND stop_loss IS NULL)),
  CHECK ((closed_at IS NULL) = (close_reason IS NULL)),
  CHECK (close_reason IS DISTINCT FROM 'left' OR kind = 'cash'),
  CHECK (close_reason IS DISTINCT FROM 'finished' OR kind = 'sng'),
  CHECK ((prize IS NOT NULL) = (close_reason IS NOT DISTINCT FROM 'finished')),
  CHECK ((place IS NOT NULL) = (close_reason IS NOT DISTINCT FROM 'finished'))
);
CREATE INDEX IF NOT EXISTS sitting_bankroll ON sitting(bankroll_id);
CREATE UNIQUE INDEX IF NOT EXISTS sitting_open_bankroll ON sitting(bankroll_id) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS buy_in (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sitting_id bigint NOT NULL REFERENCES sitting(id),
  amount bigint NOT NULL CHECK (amount > 0),
  bought_at timestamptz NOT NULL DEFAULT now(),
  equity_before bigint NOT NULL,
  stack_before bigint NOT NULL CHECK (stack_before >= 0),
  request_key uuid NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS buy_in_sitting ON buy_in(sitting_id);

ALTER TABLE training_hand ADD COLUMN IF NOT EXISTS sitting_id bigint REFERENCES sitting(id);
CREATE INDEX IF NOT EXISTS training_sitting ON training_hand(sitting_id);
CREATE UNIQUE INDEX IF NOT EXISTS training_sitting_hand ON training_hand(sitting_id, hand_no)
  WHERE sitting_id IS NOT NULL;
COMMIT;
