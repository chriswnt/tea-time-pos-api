-- Capital, cash book, attachments and import staging.

CREATE TABLE cash_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(trim(name)) > 0),
  type text NOT NULL CHECK (type IN ('CASH', 'BANK', 'QRIS_PENDING')),
  active boolean NOT NULL DEFAULT true,
  opening_confirmed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cash_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES cash_accounts (id) ON DELETE RESTRICT,
  amount_signed bigint NOT NULL CHECK (amount_signed <> 0),
  business_date date NOT NULL,
  source_type text NOT NULL CHECK (length(trim(source_type)) > 0),
  source_id uuid,
  event_key text NOT NULL UNIQUE CHECK (length(trim(event_key)) > 0),
  status text NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
  reversal_of uuid REFERENCES cash_movements (id) ON DELETE RESTRICT,
  description text,
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX cash_movements_account_date_idx
  ON cash_movements (account_id, business_date);
CREATE INDEX cash_movements_source_idx ON cash_movements (source_type, source_id);
CREATE INDEX cash_movements_business_date_idx ON cash_movements (business_date);

CREATE TABLE members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE capital_contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES members (id) ON DELETE RESTRICT,
  amount bigint NOT NULL CHECK (amount > 0),
  contribution_date date NOT NULL,
  allocation_period text NOT NULL CHECK (allocation_period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  account_id uuid NOT NULL REFERENCES cash_accounts (id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
  notes text,
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX capital_contributions_period_idx
  ON capital_contributions (allocation_period, contribution_date);
CREATE INDEX capital_contributions_member_idx ON capital_contributions (member_id);

ALTER TABLE expenses
  ADD CONSTRAINT expenses_account_id_fkey
  FOREIGN KEY (account_id) REFERENCES cash_accounts (id) ON DELETE RESTRICT;

ALTER TABLE sale_voids
  ADD CONSTRAINT sale_voids_refund_account_id_fkey
  FOREIGN KEY (refund_account_id) REFERENCES cash_accounts (id) ON DELETE RESTRICT;

ALTER TABLE purchase_payments
  ADD CONSTRAINT purchase_payments_account_id_fkey
  FOREIGN KEY (account_id) REFERENCES cash_accounts (id) ON DELETE RESTRICT;

CREATE TABLE attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_entity text NOT NULL CHECK (length(trim(owner_entity)) > 0),
  owner_id uuid NOT NULL,
  storage_path text NOT NULL UNIQUE CHECK (length(trim(storage_path)) > 0),
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX attachments_owner_idx ON attachments (owner_entity, owner_id);

CREATE TABLE import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_file text NOT NULL,
  source_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'STAGED'
    CHECK (status IN ('STAGED', 'DRY_RUN', 'APPROVED', 'IMPORTED', 'FAILED')),
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE import_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES import_batches (id) ON DELETE RESTRICT,
  source_sheet text NOT NULL,
  row_ref text NOT NULL,
  source_hash text NOT NULL,
  raw_json jsonb NOT NULL,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'VALID', 'INVALID', 'IMPORTED', 'SKIPPED')),
  issue text,
  imported_entity_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, source_sheet, row_ref, source_hash)
);

CREATE INDEX import_rows_batch_idx ON import_rows (batch_id, status);

CREATE TRIGGER cash_accounts_touch_updated_at
  BEFORE UPDATE ON cash_accounts FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER members_touch_updated_at
  BEFORE UPDATE ON members FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
