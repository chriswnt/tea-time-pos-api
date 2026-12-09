-- Core identity, master data, recipes and audit.
-- Money is BIGINT rupiah. Decimal costs/quantities use NUMERIC.

CREATE TABLE profiles (
  id uuid PRIMARY KEY,
  email text,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  role text NOT NULL CHECK (role IN ('OWNER', 'CASHIER', 'FINANCE')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'auth') THEN
    ALTER TABLE profiles
      ADD CONSTRAINT profiles_id_auth_users_fkey
      FOREIGN KEY (id) REFERENCES auth.users (id) ON DELETE RESTRICT;
  END IF;
END
$$;

CREATE TABLE business_settings (
  id smallint PRIMARY KEY CHECK (id = 1),
  brand_name text NOT NULL DEFAULT 'Tea Time',
  brand_address text,
  brand_phone text,
  ktm_discount_per_unit bigint NOT NULL DEFAULT 2000 CHECK (ktm_discount_per_unit >= 0),
  ktm_enabled boolean NOT NULL DEFAULT true,
  timezone text NOT NULL DEFAULT 'Asia/Jakarta',
  inventory_mode text NOT NULL DEFAULT 'DISABLED'
    CHECK (inventory_mode IN ('DISABLED', 'ENABLED')),
  costing_method text NOT NULL DEFAULT 'STANDARD'
    CHECK (costing_method IN ('STANDARD', 'ACTUAL')),
  payment_methods jsonb NOT NULL DEFAULT '["CASH", "QRIS", "TRANSFER"]'::jsonb
    CHECK (jsonb_typeof(payment_methods) = 'array'),
  receipt_footer text,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO business_settings (id, receipt_footer)
VALUES (1, 'Terima kasih telah membeli di Tea Time')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text UNIQUE,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  size_ml integer CHECK (size_ml IS NULL OR size_ml > 0),
  price bigint NOT NULL CHECK (price > 0),
  description text,
  image_path text,
  active boolean NOT NULL DEFAULT true,
  inventory_enabled boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX products_active_idx ON products (active);

CREATE TABLE ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  type text NOT NULL CHECK (type IN ('RAW', 'PACKAGING')),
  base_unit text NOT NULL CHECK (base_unit IN ('g', 'ml', 'pcs')),
  purchase_price bigint NOT NULL CHECK (purchase_price >= 0),
  package_qty numeric(18, 6) NOT NULL CHECK (package_qty > 0),
  package_unit text NOT NULL CHECK (length(trim(package_unit)) > 0),
  conversion_factor numeric(18, 6) CHECK (conversion_factor IS NULL OR conversion_factor > 0),
  unit_cost numeric(18, 6) NOT NULL CHECK (unit_cost >= 0),
  is_free boolean NOT NULL DEFAULT false,
  low_stock_threshold numeric(18, 3) CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ingredients_zero_cost_requires_free CHECK (purchase_price > 0 OR is_free = true)
);

CREATE INDEX ingredients_active_idx ON ingredients (active);

CREATE TABLE recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'APPROVED', 'SUPERSEDED')),
  yield_qty numeric(18, 3) NOT NULL CHECK (yield_qty > 0),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  notes text,
  approved_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  approved_at timestamptz,
  created_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, version)
);

CREATE UNIQUE INDEX recipes_one_approved_per_product
  ON recipes (product_id) WHERE status = 'APPROVED';
CREATE INDEX recipes_product_idx ON recipes (product_id);

CREATE TABLE recipe_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id uuid NOT NULL REFERENCES recipes (id) ON DELETE RESTRICT,
  ingredient_id uuid NOT NULL REFERENCES ingredients (id) ON DELETE RESTRICT,
  qty_base numeric(18, 6) NOT NULL CHECK (qty_base > 0),
  unit text NOT NULL CHECK (length(trim(unit)) > 0),
  conversion_ref text,
  approved_unit_cost numeric(18, 6) CHECK (approved_unit_cost IS NULL OR approved_unit_cost >= 0),
  approved_line_cost numeric(18, 6) CHECK (approved_line_cost IS NULL OR approved_line_cost >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recipe_id, ingredient_id)
);

CREATE INDEX recipe_items_ingredient_idx ON recipe_items (ingredient_id);

CREATE TABLE product_cost_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  recipe_id uuid REFERENCES recipes (id) ON DELETE RESTRICT,
  unit_cost numeric(18, 6) NOT NULL CHECK (unit_cost >= 0),
  effective_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUPERSEDED')),
  reason text,
  source_type text NOT NULL CHECK (source_type IN ('RECIPE', 'LEGACY', 'MANUAL')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX product_cost_history_one_active
  ON product_cost_history (product_id) WHERE status = 'ACTIVE';
CREATE INDEX product_cost_history_product_idx
  ON product_cost_history (product_id, effective_at DESC);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES profiles (id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (length(trim(action)) > 0),
  entity text NOT NULL CHECK (length(trim(entity)) > 0),
  entity_id uuid,
  before_json jsonb,
  after_json jsonb,
  reason text,
  request_id text,
  event_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_events_entity_idx ON audit_events (entity, entity_id);
CREATE INDEX audit_events_event_at_idx ON audit_events (event_at DESC);

CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_touch_updated_at
  BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER business_settings_touch_updated_at
  BEFORE UPDATE ON business_settings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER products_touch_updated_at
  BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER ingredients_touch_updated_at
  BEFORE UPDATE ON ingredients FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER recipes_touch_updated_at
  BEFORE UPDATE ON recipes FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
