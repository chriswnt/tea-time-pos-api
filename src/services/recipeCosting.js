import { createHash } from 'node:crypto';
import Decimal from 'decimal.js';
import { decimalString } from '../utils/money.js';

function normalizeTimestamp(value) {
  if (value instanceof Date) return value.toISOString();
  return String(value ?? '');
}

export function calculateRecipeCost(recipe, items) {
  const issues = [];

  if (items.length === 0) {
    issues.push({
      code: 'RECIPE_EMPTY',
      message: 'Resep belum memiliki bahan',
    });
  }

  const lines = items.map((item) => {
    if (item.ingredient_active !== true) {
      issues.push({
        code: 'INGREDIENT_INACTIVE',
        message: `Bahan ${item.ingredient_name} tidak aktif`,
        ingredient_id: item.ingredient_id,
      });
    }

    if (Number(item.purchase_price) === 0 && item.is_free !== true) {
      issues.push({
        code: 'INCOMPLETE_COST',
        message: `Biaya bahan ${item.ingredient_name} belum lengkap`,
        ingredient_id: item.ingredient_id,
      });
    }

    const unitCost = new Decimal(item.current_unit_cost ?? item.unit_cost ?? 0);
    const lineCost = new Decimal(item.qty_base)
      .mul(unitCost)
      .toDecimalPlaces(6, Decimal.ROUND_HALF_UP);

    return {
      id: item.id,
      ingredient_id: item.ingredient_id,
      ingredient_name: item.ingredient_name,
      qty_base: new Decimal(item.qty_base).toFixed(6),
      unit: item.unit,
      unit_cost: unitCost.toFixed(6),
      line_cost: lineCost.toFixed(6),
      ingredient_updated_at: normalizeTimestamp(item.ingredient_updated_at),
    };
  });

  const totalCost = lines.reduce((sum, line) => sum.plus(line.line_cost), new Decimal(0));
  const yieldQty = new Decimal(recipe.yield_qty);
  const proposedHpp = yieldQty.gt(0)
    ? totalCost.div(yieldQty).toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    : new Decimal(0);

  const fingerprintPayload = [
    String(recipe.id),
    String(recipe.revision),
    new Decimal(recipe.yield_qty).toFixed(6),
    ...lines
      .slice()
      .sort((left, right) => left.ingredient_id.localeCompare(right.ingredient_id))
      .map((line) =>
        [
          line.ingredient_id,
          line.qty_base,
          line.unit,
          line.unit_cost,
          line.ingredient_updated_at,
        ].join(':'),
      ),
  ].join('|');

  const calculationFingerprint = createHash('sha256')
    .update(fingerprintPayload)
    .digest('hex');

  return {
    lines,
    issues,
    totalCost: totalCost.toFixed(6),
    proposedHpp: proposedHpp.toNumber(),
    calculationFingerprint,
    canApprove: issues.length === 0,
  };
}

export function serializeCalculation(recipe, calculation) {
  return {
    recipe_id: recipe.id,
    revision: recipe.revision,
    yield_qty: decimalString(recipe.yield_qty),
    lines: calculation.lines.map((line) => ({
      ingredient_id: line.ingredient_id,
      ingredient_name: line.ingredient_name,
      qty: decimalString(line.qty_base),
      unit: line.unit,
      unit_cost: decimalString(line.unit_cost),
      line_cost: decimalString(line.line_cost),
    })),
    total_cost: decimalString(calculation.totalCost),
    proposed_hpp: calculation.proposedHpp,
    currency: 'IDR',
    rounding: 'HALF_UP',
    issues: calculation.issues,
    can_approve: calculation.canApprove,
    calculation_fingerprint: calculation.calculationFingerprint,
  };
}
