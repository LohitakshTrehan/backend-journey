-- Chapter 34: a double-entry ledger, and the card top-ups that feed it.

-- An account. A posting adds its amount to the balance: debits are positive, credits negative.
-- normal says which way the account usually leans: assets and expenses are debit-normal, and
-- what we owe (wallets) is credit-normal. An account with no_overdraft can't lean the other way.
CREATE TABLE IF NOT EXISTS accounts (
  id text PRIMARY KEY,
  currency char(3) NOT NULL,
  normal text NOT NULL CHECK (normal IN ('debit', 'credit')),
  no_overdraft boolean NOT NULL DEFAULT false,
  balance bigint NOT NULL DEFAULT 0,
  CONSTRAINT no_overdraft CHECK (NOT no_overdraft OR (CASE normal WHEN 'debit' THEN balance ELSE -balance END) >= 0)
);

-- A transfer: one key, safe to send again, and the hash of what it asked for.
CREATE TABLE IF NOT EXISTS transfers (
  id bigserial PRIMARY KEY,
  key text NOT NULL UNIQUE,
  request_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- A transfer's postings, in minor units (cents). They never change.
CREATE TABLE IF NOT EXISTS postings (
  id bigserial PRIMARY KEY,
  transfer_id bigint NOT NULL REFERENCES transfers (id),
  account_id text NOT NULL REFERENCES accounts (id),
  amount bigint NOT NULL CHECK (amount <> 0)
);
CREATE INDEX IF NOT EXISTS postings_by_transfer ON postings (transfer_id);
CREATE INDEX IF NOT EXISTS postings_by_account ON postings (account_id);

-- Every transfer's postings sum to zero, checked when its transaction commits.
CREATE OR REPLACE FUNCTION check_transfer_balances() RETURNS trigger AS $$
BEGIN
  IF (SELECT sum(amount) FROM postings WHERE transfer_id = NEW.transfer_id) <> 0 THEN
    RAISE EXCEPTION 'transfer % does not balance', NEW.transfer_id;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS postings_balance ON postings;
CREATE CONSTRAINT TRIGGER postings_balance AFTER INSERT ON postings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_transfer_balances();

-- Postings are never changed or deleted: a mistake is corrected by a new transfer.
CREATE OR REPLACE FUNCTION refuse_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS postings_append_only ON postings;
CREATE TRIGGER postings_append_only BEFORE UPDATE OR DELETE ON postings
  FOR EACH ROW EXECUTE FUNCTION refuse_change();

-- A card top-up of a wallet, from our key to the provider's charge.
CREATE TABLE IF NOT EXISTS payments (
  id bigserial PRIMARY KEY,
  key text NOT NULL UNIQUE,
  wallet text NOT NULL REFERENCES accounts (id),
  amount bigint NOT NULL CHECK (amount > 0),
  charge_id text UNIQUE,
  status text NOT NULL DEFAULT 'created'
    CHECK (status IN ('created', 'pending', 'succeeded', 'failed', 'refunded'))
);

-- Every webhook event handled, by the provider's event id.
CREATE TABLE IF NOT EXISTS webhook_events (
  event_id text PRIMARY KEY,
  type text NOT NULL,
  handled_at timestamptz NOT NULL DEFAULT now()
);

-- Every settlement line reconciled: at most one charge line and one refund line per charge. blocked
-- marks a refund the wallet couldn't cover when its file was reconciled. Its money went to suspense
-- then, so it stays blocked whenever that file is reconciled again.
CREATE TABLE IF NOT EXISTS settlement_lines (
  batch text NOT NULL,
  charge_id text NOT NULL,
  type text NOT NULL CHECK (type IN ('charge', 'refund')),
  gross bigint NOT NULL,
  fee bigint NOT NULL,
  net bigint NOT NULL,
  blocked boolean NOT NULL DEFAULT false,
  PRIMARY KEY (charge_id, type)
);
