-- Operating expenses and their categories.

CREATE TABLE expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(trim(name)) > 0),
  accounting_type text NOT NULL
    CHECK (accounting_type IN ('OPERATING', 'INVENTORY', 'ASSET', 'OTHER')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO expense_categories (name, accounting_type)
VALUES
  ('Operasional', 'OPERATING'),
  ('Pembelian Bahan', 'INVENTORY'),
  ('Peralatan', 'ASSET'),
  ('Lain-lain', 'OTHER')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES expense_categories (id) ON DELETE RESTRICT,
  description text NOT NULL CHECK (length(trim(description)) > 0),
  amount bigint NOT NULL CHECK (amount > 0),
  expense_date date NOT NULL,
  account_id uuid,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED')),
  source_ref text,
  notes text,
  posted_at timestamptz,
  reversed_at timestamptz,
  reversal_date date,
  reversal_reason text,
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX expenses_date_status_idx ON expenses (expense_date, status);
CREATE INDEX expenses_category_idx ON expenses (category_id);

CREATE TRIGGER expense_categories_touch_updated_at
  BEFORE UPDATE ON expense_categories FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER expenses_touch_updated_at
  BEFORE UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
