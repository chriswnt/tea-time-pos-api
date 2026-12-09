-- Immutable inventory ledger, balances, purchasing and production.

CREATE TABLE stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ingredient_id uuid REFERENCES ingredients (id) ON DELETE RESTRICT,
  product_id uuid REFERENCES products (id) ON DELETE RESTRICT,
  qty_delta numeric(18, 6) NOT NULL CHECK (qty_delta <> 0),
  type text NOT NULL CHECK (
    type IN (
      'OPENING',
      'PURCHASE_RECEIPT',
      'PRODUCTION_INPUT',
      'PRODUCTION_OUTPUT',
      'SALE',
      'RETURN',
      'DAMAGE',
      'ADJUSTMENT'
    )
  ),
  source_type text NOT NULL CHECK (length(trim(source_type)) > 0),
  source_id uuid,
  event_key text NOT NULL UNIQUE CHECK (length(trim(event_key)) > 0),
  event_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_movements_exactly_one_item
    CHECK (((ingredient_id IS NOT NULL)::int + (product_id IS NOT NULL)::int) = 1)
);

CREATE INDEX stock_movements_ingredient_event_idx
  ON stock_movements (ingredient_id, event_at DESC);
CREATE INDEX stock_movements_product_event_idx
  ON stock_movements (product_id, event_at DESC);
CREATE INDEX stock_movements_source_idx ON stock_movements (source_type, source_id);

CREATE TABLE stock_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ingredient_id uuid UNIQUE REFERENCES ingredients (id) ON DELETE RESTRICT,
  product_id uuid UNIQUE REFERENCES products (id) ON DELETE RESTRICT,
  qty_on_hand numeric(18, 3) NOT NULL DEFAULT 0 CHECK (qty_on_hand >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_balances_exactly_one_item
    CHECK (((ingredient_id IS NOT NULL)::int + (product_id IS NOT NULL)::int) = 1)
);

CREATE TABLE purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE,
  supplier text NOT NULL CHECK (length(trim(supplier)) > 0),
  purchaser_id uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  purchase_date date NOT NULL,
  total bigint NOT NULL DEFAULT 0 CHECK (total >= 0),
  receipt_status text NOT NULL DEFAULT 'DRAFT'
    CHECK (receipt_status IN ('DRAFT', 'PENDING', 'RECEIVED', 'CANCELLED')),
  payment_status text NOT NULL DEFAULT 'UNPAID'
    CHECK (payment_status IN ('UNPAID', 'PAID', 'PARTIAL')),
  notes text,
  received_at timestamptz,
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX purchases_purchase_date_idx ON purchases (purchase_date DESC);
CREATE INDEX purchases_status_idx ON purchases (receipt_status, payment_status);

CREATE TABLE purchase_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES purchases (id) ON DELETE RESTRICT,
  ingredient_id uuid NOT NULL REFERENCES ingredients (id) ON DELETE RESTRICT,
  qty numeric(18, 6) NOT NULL CHECK (qty > 0),
  unit text NOT NULL CHECK (length(trim(unit)) > 0),
  qty_base numeric(18, 6) NOT NULL CHECK (qty_base > 0),
  unit_price bigint NOT NULL CHECK (unit_price >= 0),
  line_total bigint NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_items_line_total_matches
    CHECK (line_total = round(qty * unit_price)::bigint)
);

CREATE INDEX purchase_items_purchase_idx ON purchase_items (purchase_id);
CREATE INDEX purchase_items_ingredient_idx ON purchase_items (ingredient_id);

CREATE TABLE purchase_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES purchases (id) ON DELETE RESTRICT,
  account_id uuid,
  amount bigint NOT NULL CHECK (amount > 0),
  payment_date date NOT NULL,
  reference text,
  status text NOT NULL DEFAULT 'PAID' CHECK (status IN ('PAID', 'REVERSED')),
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX purchase_payments_purchase_idx ON purchase_payments (purchase_id);

CREATE TABLE production_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  recipe_id uuid NOT NULL REFERENCES recipes (id) ON DELETE RESTRICT,
  batch_no text NOT NULL UNIQUE,
  produced_at timestamptz NOT NULL DEFAULT now(),
  business_date date NOT NULL,
  target_qty integer NOT NULL CHECK (target_qty > 0),
  qty_good integer NOT NULL DEFAULT 0 CHECK (qty_good >= 0),
  qty_waste integer NOT NULL DEFAULT 0 CHECK (qty_waste >= 0),
  total_cost numeric(18, 6) CHECK (total_cost IS NULL OR total_cost >= 0),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED')),
  notes text,
  posted_at timestamptz,
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX production_batches_business_date_idx
  ON production_batches (business_date DESC, status);

CREATE TABLE production_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES production_batches (id) ON DELETE RESTRICT,
  ingredient_id uuid NOT NULL REFERENCES ingredients (id) ON DELETE RESTRICT,
  qty_used numeric(18, 6) NOT NULL CHECK (qty_used > 0),
  unit text NOT NULL CHECK (length(trim(unit)) > 0),
  cost_snapshot numeric(18, 6) NOT NULL CHECK (cost_snapshot >= 0),
  conversion_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, ingredient_id)
);

CREATE INDEX production_items_batch_idx ON production_items (batch_id);

CREATE TRIGGER purchases_touch_updated_at
  BEFORE UPDATE ON purchases FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER production_batches_touch_updated_at
  BEFORE UPDATE ON production_batches FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
