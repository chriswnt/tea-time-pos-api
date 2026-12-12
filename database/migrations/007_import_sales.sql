-- Idempotency for historical sales imports: a legacy reference may only be
-- imported once. Rows created by normal checkout keep legacy_ref NULL.
CREATE UNIQUE INDEX sales_legacy_ref_unique
  ON sales (legacy_ref)
  WHERE legacy_ref IS NOT NULL;
