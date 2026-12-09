import Decimal from 'decimal.js';
import { roundRupiah } from '../utils/money.js';

function groupBy(items, keySelector) {
  const map = new Map();
  for (const item of items) {
    const key = keySelector(item);
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  }
  return map;
}

function enumerateDates(from, to) {
  const dates = [];
  const [fromYear, fromMonth, fromDay] = from.split('-').map(Number);
  const [toYear, toMonth, toDay] = to.split('-').map(Number);
  let cursor = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const end = Date.UTC(toYear, toMonth - 1, toDay);

  while (cursor <= end) {
    dates.push(new Date(cursor).toISOString().slice(0, 10));
    cursor += 24 * 60 * 60 * 1000;
  }
  return dates;
}

export function aggregateSales({
  from,
  to,
  sales,
  items,
  voids,
  voidItems,
  includeCost = true,
}) {
  const itemsBySale = groupBy(items, (item) => item.sale_id);
  const voidItemsBySale = groupBy(voidItems, (item) => item.sale_id);
  const seriesMap = new Map();

  let postedCount = 0;
  let voidCount = 0;
  let quantitySold = 0;
  let subtotal = 0;
  let discountTotal = 0;
  let netSales = 0;
  let hpp = new Decimal(0);
  let costMissing = false;

  const paymentMap = new Map();
  const productMap = new Map();

  for (const date of enumerateDates(from, to)) {
    seriesMap.set(date, { date, net_sales: 0, transaction_count: 0 });
  }

  for (const sale of sales) {
    postedCount += 1;
    subtotal += Number(sale.subtotal);
    discountTotal += Number(sale.discount_total);
    netSales += Number(sale.total);

    const series = seriesMap.get(sale.business_date);
    if (series) {
      series.net_sales += Number(sale.total);
      series.transaction_count += 1;
    }

    paymentMap.set(
      sale.payment_method,
      (paymentMap.get(sale.payment_method) ?? 0) + Number(sale.total),
    );

    for (const item of itemsBySale.get(sale.id) ?? []) {
      const qty = Number(item.qty);
      quantitySold += qty;
      if (item.unit_cost === null) {
        costMissing = true;
      } else {
        hpp = hpp.plus(new Decimal(qty).mul(new Decimal(item.unit_cost)));
      }

      const product = productMap.get(item.product_id) ?? {
        product_id: item.product_id,
        name: item.product_name_snapshot,
        qty: 0,
        net_sales: 0,
      };
      product.qty += qty;
      product.net_sales += Number(item.line_total);
      productMap.set(item.product_id, product);
    }
  }

  for (const voidEvent of voids) {
    voidCount += 1;
    subtotal -= Number(voidEvent.subtotal);
    discountTotal -= Number(voidEvent.discount_total);
    netSales -= Number(voidEvent.total);

    const series = seriesMap.get(voidEvent.business_date);
    if (series) {
      series.net_sales -= Number(voidEvent.total);
      series.transaction_count -= 1;
    }

    paymentMap.set(
      voidEvent.payment_method,
      (paymentMap.get(voidEvent.payment_method) ?? 0) - Number(voidEvent.total),
    );

    for (const item of voidItemsBySale.get(voidEvent.sale_id) ?? []) {
      const qty = Number(item.qty);
      quantitySold -= qty;
      if (item.unit_cost === null) {
        costMissing = true;
      } else {
        hpp = hpp.minus(new Decimal(qty).mul(new Decimal(item.unit_cost)));
      }

      const product = productMap.get(item.product_id) ?? {
        product_id: item.product_id,
        name: item.product_name_snapshot,
        qty: 0,
        net_sales: 0,
      };
      product.qty -= qty;
      product.net_sales -= Number(item.line_total);
      productMap.set(item.product_id, product);
    }
  }

  const summary = {
    posted_count: postedCount,
    void_count: voidCount,
    transaction_count: postedCount - voidCount,
    quantity_sold: quantitySold,
    gross_sales: subtotal,
    discount_total: discountTotal,
    net_sales: netSales,
  };

  if (includeCost) {
    if (costMissing) {
      summary.total_hpp = null;
      summary.gross_profit = null;
    } else {
      summary.total_hpp = roundRupiah(hpp.toFixed(6));
      summary.gross_profit = netSales - summary.total_hpp;
    }
  }

  return {
    summary,
    series: [...seriesMap.values()].sort((left, right) => left.date.localeCompare(right.date)),
    payment_breakdown: [...paymentMap.entries()].map(([payment_method, amount]) => ({
      payment_method,
      amount,
    })),
    products: [...productMap.values()].sort(
      (left, right) => right.net_sales - left.net_sales || left.name.localeCompare(right.name),
    ),
  };
}

export function aggregateExpenses(expenses, { from, to }) {
  let operatingExpenses = 0;
  let otherExpenses = 0;

  for (const expense of expenses) {
    const amount = Number(expense.amount);
    const inExpensePeriod =
      expense.expense_date >= from && expense.expense_date <= to;
    const inReversalPeriod =
      expense.status === 'REVERSED' &&
      expense.reversal_date &&
      expense.reversal_date >= from &&
      expense.reversal_date <= to;

    if (expense.status !== 'POSTED' && expense.status !== 'REVERSED') continue;

    if (inExpensePeriod) {
      if (expense.accounting_type === 'OPERATING') operatingExpenses += amount;
      else if (expense.accounting_type === 'OTHER') otherExpenses += amount;
    }
    if (inReversalPeriod) {
      if (expense.accounting_type === 'OPERATING') operatingExpenses -= amount;
      else if (expense.accounting_type === 'OTHER') otherExpenses -= amount;
    }
  }

  return { operating_expenses: operatingExpenses, other_expenses: otherExpenses };
}
