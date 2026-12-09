-- Sales ledger, receipt snapshots, voids and idempotency records.

CREATE TABLE invoice_counters (
  business_date date PRIMARY KEY,
  next_seq integer NOT NULL DEFAULT 0 CHECK (next_seq >= 0)
);

CREATE TABLE sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no text NOT NULL UNIQUE,
  cashier_id uuid NOT NULL REFERENCES profiles (id) ON DELETE RESTRICT,
  business_date date NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  legacy_ref text,
  subtotal bigint NOT NULL CHECK (subtotal >= 0),
  discount_total bigint NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  total bigint NOT NULL CHECK (total >= 0),
  payment_method text NOT NULL CHECK (payment_method IN ('CASH', 'QRIS', 'TRANSFER')),
  amount_received bigint CHECK (amount_received IS NULL OR amount_received >= 0),
  change_amount bigint CHECK (change_amount IS NULL OR change_amount >= 0),
  status text NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'VOID')),
  ktm boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_discount_not_above_subtotal CHECK (discount_total <= subtotal),
  CONSTRAINT sales_total_matches CHECK (total = subtotal - discount_total)
);

CREATE INDEX sales_business_date_status_idx ON sales (business_date, status);
CREATE INDEX sales_cashier_business_date_idx ON sales (cashier_id, business_date);
CREATE INDEX sales_occurred_at_idx ON sales (occurred_at DESC, id DESC);

CREATE TABLE sale_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES sales (id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  product_name_snapshot text NOT NULL,
  qty integer NOT NULL CHECK (qty > 0),
  unit_price bigint NOT NULL CHECK (unit_price >= 0),
  unit_cost numeric(18, 6) CHECK (unit_cost IS NULL OR unit_cost >= 0),
  cost_version_id uuid REFERENCES product_cost_history (id) ON DELETE RESTRICT,
  discount bigint NOT NULL DEFAULT 0 CHECK (discount >= 0),
  line_total bigint NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sale_items_line_total_matches CHECK (line_total = qty * unit_price - discount),
  CONSTRAINT sale_items_discount_not_above_line CHECK (discount <= qty * unit_price)
);

CREATE INDEX sale_items_sale_idx ON sale_items (sale_id);
CREATE INDEX sale_items_product_idx ON sale_items (product_id);

CREATE TABLE sale_voids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL UNIQUE REFERENCES sales (id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES profiles (id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  return_details jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(return_details) = 'array'),
  refund_amount bigint NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
  refund_account_id uuid,
  reversed_at timestamptz NOT NULL DEFAULT now(),
  business_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sale_voids_business_date_idx ON sale_voids (business_date);

CREATE TABLE idempotency_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operation text NOT NULL,
  actor_id uuid NOT NULL REFERENCES profiles (id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  status text NOT NULL DEFAULT 'IN_PROGRESS'
    CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'FAILED')),
  result_entity_id uuid,
  response_status integer,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (operation, actor_id, idempotency_key)
);

CREATE INDEX idempotency_requests_actor_idx ON idempotency_requests (actor_id, created_at DESC);

CREATE TRIGGER sales_touch_updated_at
  BEFORE UPDATE ON sales FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER idempotency_requests_touch_updated_at
  BEFORE UPDATE ON idempotency_requests FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
