import Decimal from 'decimal.js';

export function toSafeRupiah(value) {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    throw new Error('Nilai rupiah berada di luar safe integer range');
  }
  return number;
}

export function roundRupiah(value) {
  return new Decimal(value).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export function toDecimalString(value) {
  return new Decimal(value).toFixed(6);
}
