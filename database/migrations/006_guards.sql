-- Database guards: append-only ledgers, immutable posted documents and
-- protected approved cost versions. Services still enforce business rules.

CREATE OR REPLACE FUNCTION forbid_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Record % pada % bersifat immutable', TG_OP, TG_TABLE_NAME
    USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER audit_events_append_only
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TRIGGER sale_items_append_only
  BEFORE UPDATE OR DELETE ON sale_items
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TRIGGER sale_voids_append_only
  BEFORE UPDATE OR DELETE ON sale_voids
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TRIGGER stock_movements_append_only
  BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TRIGGER cash_movements_append_only
  BEFORE UPDATE OR DELETE ON cash_movements
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE TRIGGER purchase_payments_append_only
  BEFORE UPDATE OR DELETE ON purchase_payments
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE OR REPLACE FUNCTION guard_approved_recipe()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'APPROVED' THEN
    IF NEW.status NOT IN ('APPROVED', 'SUPERSEDED') THEN
      RAISE EXCEPTION 'Status resep approved tidak dapat diubah ke %', NEW.status
        USING ERRCODE = '23514';
    END IF;
    IF NEW.product_id <> OLD.product_id
      OR NEW.version <> OLD.version
      OR NEW.yield_qty <> OLD.yield_qty
      OR NEW.revision <> OLD.revision
      OR NEW.notes IS DISTINCT FROM OLD.notes
      OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
      OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
      RAISE EXCEPTION 'Resep approved bersifat immutable kecuali status supersede'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER recipes_guard_approved
  BEFORE UPDATE ON recipes
  FOR EACH ROW EXECUTE FUNCTION guard_approved_recipe();

CREATE OR REPLACE FUNCTION guard_recipe_item()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  target_recipe uuid;
  recipe_status text;
BEGIN
  target_recipe := COALESCE(NEW.recipe_id, OLD.recipe_id);
  SELECT status INTO recipe_status FROM recipes WHERE id = target_recipe;
  IF recipe_status IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'Item resep hanya dapat diubah saat status DRAFT'
      USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER recipe_items_guard
  BEFORE INSERT OR UPDATE OR DELETE ON recipe_items
  FOR EACH ROW EXECUTE FUNCTION guard_recipe_item();

CREATE OR REPLACE FUNCTION guard_cost_history()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'SUPERSEDED' THEN
    RAISE EXCEPTION 'Cost version yang sudah superseded bersifat immutable'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.product_id <> OLD.product_id
    OR NEW.recipe_id IS DISTINCT FROM OLD.recipe_id
    OR NEW.unit_cost <> OLD.unit_cost
    OR NEW.effective_at <> OLD.effective_at
    OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
    OR NEW.reason IS DISTINCT FROM OLD.reason
    OR NEW.source_type <> OLD.source_type
    OR NEW.status <> 'SUPERSEDED' THEN
    RAISE EXCEPTION 'Hanya status ACTIVE ke SUPERSEDED yang diizinkan'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER product_cost_history_guard
  BEFORE UPDATE ON product_cost_history
  FOR EACH ROW EXECUTE FUNCTION guard_cost_history();

CREATE TRIGGER product_cost_history_no_delete
  BEFORE DELETE ON product_cost_history
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE OR REPLACE FUNCTION guard_expense_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'DRAFT' THEN
    IF NEW.status NOT IN ('DRAFT', 'POSTED') THEN
      RAISE EXCEPTION 'Draft expense hanya dapat menjadi POSTED'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'POSTED' THEN
    IF NEW.status <> 'REVERSED' THEN
      RAISE EXCEPTION 'Expense POSTED hanya dapat di-reverse'
        USING ERRCODE = '23514';
    END IF;
    IF NEW.category_id <> OLD.category_id
      OR NEW.description <> OLD.description
      OR NEW.amount <> OLD.amount
      OR NEW.expense_date <> OLD.expense_date
      OR NEW.account_id IS DISTINCT FROM OLD.account_id THEN
      RAISE EXCEPTION 'Nilai expense POSTED tidak dapat diubah'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Expense yang sudah REVERSED bersifat immutable'
    USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER expenses_guard_update
  BEFORE UPDATE ON expenses
  FOR EACH ROW EXECUTE FUNCTION guard_expense_update();

CREATE FUNCTION guard_expense_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Hanya expense DRAFT yang dapat dihapus'
      USING ERRCODE = '23514';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER expenses_guard_delete
  BEFORE DELETE ON expenses
  FOR EACH ROW EXECUTE FUNCTION guard_expense_delete();
