-- One row per uploaded site. draft -> settling -> active -> expired | removed
CREATE TABLE pins (
  id          TEXT PRIMARY KEY,
  status      TEXT NOT NULL,
  cid         TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  files       INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  name        TEXT,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX pins_status ON pins (status, expires_at);
CREATE INDEX pins_cid ON pins (cid);

-- One row per payment. `key` is what can be spent once, so a payment can't buy two things.
CREATE TABLE payments (
  key          TEXT PRIMARY KEY,
  pin_id       TEXT NOT NULL,
  kind         TEXT NOT NULL,     -- new | renew
  status       TEXT NOT NULL,     -- settling | paid
  rail         TEXT NOT NULL,
  payer        TEXT,
  nonce        TEXT,
  tx           TEXT,
  amount_cents INTEGER NOT NULL,
  created_at   INTEGER NOT NULL,
  settle_by    INTEGER NOT NULL   -- after this the payment can no longer land
);
CREATE INDEX payments_status ON payments (status);
