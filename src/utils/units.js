import Decimal from 'decimal.js';
import { AppError } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';

export const BASE_UNITS = Object.freeze(['g', 'ml', 'pcs']);

const KNOWN_FACTORS = Object.freeze({
  g: { kg: '1000' },
  ml: { l: '1000' },
  pcs: {},
});

export function resolveConversionFactor(unit, baseUnit, conversionFactor) {
  const source = String(unit).trim().toLowerCase();
  const target = String(baseUnit).trim().toLowerCase();

  if (source === target) {
    return new Decimal(1);
  }

  if (conversionFactor !== null && conversionFactor !== undefined) {
    const factor = new Decimal(conversionFactor);
    if (!factor.isFinite() || factor.lte(0)) {
      throw new AppError(422, ErrorCodes.INVALID_CONVERSION, 'conversion_factor harus lebih dari 0');
    }
    return factor;
  }

  const known = KNOWN_FACTORS[target]?.[source];
  if (known) {
    return new Decimal(known);
  }

  throw new AppError(
    422,
    ErrorCodes.INVALID_CONVERSION,
    `Konversi ${unit} ke ${baseUnit} tidak didukung tanpa conversion_factor`,
    [
      {
        field: 'package_unit',
        code: ErrorCodes.INVALID_CONVERSION,
        message: 'Satuan berbeda dimensi harus memakai conversion_factor yang disetujui owner',
      },
    ],
  );
}

export function computeUnitCost({
  purchasePrice,
  packageQty,
  packageUnit,
  baseUnit,
  conversionFactor = null,
}) {
  const factor = resolveConversionFactor(packageUnit, baseUnit, conversionFactor);
  const baseQty = new Decimal(packageQty).mul(factor);
  if (!baseQty.isFinite() || baseQty.lte(0)) {
    throw new AppError(422, ErrorCodes.INVALID_CONVERSION, 'Isi kemasan dalam satuan dasar harus > 0');
  }

  return {
    unitCost: new Decimal(purchasePrice).div(baseQty).toFixed(6),
    baseQty: baseQty.toFixed(6),
  };
}

export function recipeQtyToBase(qty, unit, ingredient) {
  return new Decimal(qty)
    .mul(
      resolveConversionFactor(
        unit,
        ingredient.base_unit,
        ingredient.conversion_factor ?? null,
      ),
    )
    .toFixed(6);
}
