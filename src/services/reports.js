import { errors } from '../errors/AppError.js';
import {
  cashOpeningBalances,
  cashPeriodTotals,
  countLowStockItems,
  listCapitalContributions,
  listConfiguredCashAccounts,
  listExpenseEvents,
  listSaleEvents,
  listSaleItemEvents,
  listVoidEvents,
  listVoidItemEvents,
} from '../repositories/reports.js';
import { getSettings } from '../repositories/settings.js';
import { rowsToCsv } from '../utils/csv.js';
import { todayInTimeZone } from '../utils/date.js';
import { aggregateExpenses, aggregateSales } from './reportAggregator.js';

const MAX_RANGE_DAYS = 366;

function resolveRange(query, timezone) {
  const today = todayInTimeZone(timezone);
  const from = query.from ?? today;
  const to = query.to ?? today;

  if (from > to) {
    throw errors.invalidDate('Rentang tanggal tidak valid');
  }

  const dayNumber = (value) => {
    const [year, month, day] = value.split('-').map(Number);
    return Date.UTC(year, month - 1, day) / (24 * 60 * 60 * 1000);
  };
  if (dayNumber(to) - dayNumber(from) + 1 > MAX_RANGE_DAYS) {
    throw errors.invalidDate(`Rentang maksimal ${MAX_RANGE_DAYS} hari`);
  }

  return { from, to };
}

async function loadSettings(db) {
  const settings = await getSettings(db);
  if (!settings) {
    throw errors.serviceUnavailable('Konfigurasi bisnis belum tersedia');
  }
  return settings;
}

async function buildSalesData(
  db,
  { from, to, cashierId, paymentMethod, includeCost = true },
) {
  const filters = { from, to, cashierId, paymentMethod };
  const [sales, items, voids, voidItems] = await Promise.all([
    listSaleEvents(db, filters),
    listSaleItemEvents(db, filters),
    listVoidEvents(db, filters),
    listVoidItemEvents(db, filters),
  ]);

  return aggregateSales({
    from,
    to,
    sales,
    items,
    voids,
    voidItems,
    includeCost,
  });
}

function salesReportPayload({ from, to, settings, aggregate }) {
  return {
    from,
    to,
    timezone: settings.timezone,
    currency: 'IDR',
    scope: 'SALES_LEDGER',
    costing_method: settings.costing_method,
    reversal_policy: 'EVENT_DATE',
    ...aggregate,
  };
}

function csvForSales(report) {
  return rowsToCsv([
    ['Laporan Penjualan Tea Time'],
    ['Dari', report.from],
    ['Sampai', report.to],
    ['Timezone', report.timezone],
    ['Metode biaya', report.costing_method],
    [],
    ['Metrik', 'Nilai'],
    ['Transaksi bersih', report.summary.transaction_count],
    ['Transaksi posted', report.summary.posted_count],
    ['Transaksi void', report.summary.void_count],
    ['Qty terjual', report.summary.quantity_sold],
    ['Gross sales', report.summary.gross_sales],
    ['Diskon', report.summary.discount_total],
    ['Net sales', report.summary.net_sales],
    ['HPP', report.summary.total_hpp ?? 'UNCONFIGURED'],
    ['Laba kotor', report.summary.gross_profit ?? 'UNCONFIGURED'],
    [],
    ['Tanggal', 'Net sales', 'Transaksi'],
    ...report.series.map((row) => [row.date, row.net_sales, row.transaction_count]),
    [],
    ['Produk', 'Qty', 'Net sales'],
    ...report.products.map((row) => [row.name, row.qty, row.net_sales]),
  ]);
}

function csvForProfitLoss(report) {
  return rowsToCsv([
    ['Laporan Laba Rugi Tea Time'],
    ['Dari', report.from],
    ['Sampai', report.to],
    ['Timezone', report.timezone],
    ['Scope', report.scope],
    [],
    ['Metrik', 'Nilai'],
    ['Net sales', report.net_sales],
    ['HPP', report.cost_of_goods ?? 'UNCONFIGURED'],
    ['Laba kotor', report.gross_profit ?? 'UNCONFIGURED'],
    ['Beban operasional', report.operating_expenses],
    ['Pendapatan lain', report.other_income],
    ['Beban lain', report.other_expenses],
    ['Laba bersih', report.net_profit ?? 'UNCONFIGURED'],
    ['Metode biaya', report.costing_method],
  ]);
}

function csvForCashFlow(report) {
  return rowsToCsv([
    ['Laporan Arus Kas Tea Time'],
    ['Dari', report.from],
    ['Sampai', report.to],
    ['Timezone', report.timezone],
    ['Status konfigurasi', report.configuration_status],
    [],
    ['Metrik', 'Nilai'],
    ['Saldo awal', report.opening_balance ?? 'UNCONFIGURED'],
    ['Kas masuk', report.inflow ?? 'UNCONFIGURED'],
    ['Kas keluar', report.outflow ?? 'UNCONFIGURED'],
    ['Saldo akhir', report.closing_balance ?? 'UNCONFIGURED'],
    [],
    ['Akun', 'Tipe', 'Saldo awal', 'Masuk', 'Keluar', 'Saldo akhir'],
    ...report.breakdown.map((row) => [
      row.name,
      row.type,
      row.opening_balance,
      row.inflow,
      row.outflow,
      row.closing_balance,
    ]),
  ]);
}

function csvForCapital(report) {
  return rowsToCsv([
    ['Laporan Modal Tea Time'],
    ['Dari', report.from],
    ['Sampai', report.to],
    ['Timezone', report.timezone],
    ['Scope', report.scope],
    [],
    ['Total kontribusi', report.total_contributions],
    [],
    ['Anggota', 'Total kontribusi', 'Jumlah setoran'],
    ...report.by_member.map((row) => [
      row.member_name,
      row.total_contributions,
      row.contribution_count,
    ]),
  ]);
}

export function createReportsService({ db }) {
  return {
    async salesReport({ query }) {
      const settings = await loadSettings(db);
      const { from, to } = resolveRange(query, settings.timezone);
      const aggregate = await buildSalesData(db, {
        from,
        to,
        paymentMethod: query.payment_method,
        includeCost: true,
      });
      return salesReportPayload({ from, to, settings, aggregate });
    },

    async profitLoss({ query }) {
      const settings = await loadSettings(db);
      const { from, to } = resolveRange(query, settings.timezone);
      const aggregate = await buildSalesData(db, { from, to, includeCost: true });
      const expenseRows = await listExpenseEvents(db, { from, to });
      const expenseTotals = aggregateExpenses(expenseRows, { from, to });

      const grossProfit = aggregate.summary.gross_profit;
      const netProfit =
        grossProfit === null
          ? null
          : grossProfit - expenseTotals.operating_expenses - expenseTotals.other_expenses;

      return {
        from,
        to,
        timezone: settings.timezone,
        currency: 'IDR',
        scope: 'SALES_LEDGER_EXPENSES',
        costing_method: settings.costing_method,
        reversal_policy: 'EVENT_DATE',
        net_sales: aggregate.summary.net_sales,
        cost_of_goods: aggregate.summary.total_hpp,
        gross_profit: grossProfit,
        operating_expenses: expenseTotals.operating_expenses,
        other_income: 0,
        other_expenses: expenseTotals.other_expenses,
        net_profit: netProfit,
      };
    },

    async cashFlow({ query }) {
      const settings = await loadSettings(db);
      const { from, to } = resolveRange(query, settings.timezone);
      const accounts = await listConfiguredCashAccounts(db);

      if (accounts.length === 0) {
        return {
          from,
          to,
          timezone: settings.timezone,
          scope: 'CASH_LEDGER',
          configuration_status: 'UNCONFIGURED',
          opening_balance: null,
          inflow: null,
          outflow: null,
          closing_balance: null,
          breakdown: [],
        };
      }

      let selectedAccounts = accounts;
      if (query.account_id) {
        selectedAccounts = accounts.filter((account) => account.id === query.account_id);
        if (selectedAccounts.length === 0) {
          throw errors.notFound('Akun kas tidak ditemukan atau belum dikonfigurasi');
        }
      }

      const accountId = query.account_id;
      const [openingRows, periodRows] = await Promise.all([
        cashOpeningBalances(db, { from, accountId }),
        cashPeriodTotals(db, { from, to, accountId }),
      ]);
      const openingMap = new Map(
        openingRows.map((row) => [row.account_id, Number(row.total)]),
      );
      const periodMap = new Map(periodRows.map((row) => [row.account_id, row]));

      const breakdown = selectedAccounts.map((account) => {
        const opening = openingMap.get(account.id) ?? 0;
        const period = periodMap.get(account.id);
        const inflow = Number(period?.inflow ?? 0);
        const outflow = Number(period?.outflow ?? 0);
        return {
          account_id: account.id,
          name: account.name,
          type: account.type,
          opening_balance: opening,
          inflow,
          outflow,
          closing_balance: opening + inflow - outflow,
        };
      });

      return {
        from,
        to,
        timezone: settings.timezone,
        scope: 'CASH_LEDGER',
        configuration_status: 'CONFIGURED',
        opening_balance: breakdown.reduce((sum, row) => sum + row.opening_balance, 0),
        inflow: breakdown.reduce((sum, row) => sum + row.inflow, 0),
        outflow: breakdown.reduce((sum, row) => sum + row.outflow, 0),
        closing_balance: breakdown.reduce((sum, row) => sum + row.closing_balance, 0),
        breakdown,
      };
    },

    async capital({ query }) {
      const settings = await loadSettings(db);
      const { from, to } = resolveRange(query, settings.timezone);
      const rows = await listCapitalContributions(db, {
        from,
        to,
        memberId: query.member_id,
      });

      const byMember = new Map();
      let total = 0;
      for (const row of rows) {
        const amount = Number(row.amount);
        total += amount;
        const member = byMember.get(row.member_id) ?? {
          member_id: row.member_id,
          member_name: row.member_name,
          total_contributions: 0,
          contribution_count: 0,
        };
        member.total_contributions += amount;
        member.contribution_count += 1;
        byMember.set(row.member_id, member);
      }

      return {
        from,
        to,
        timezone: settings.timezone,
        scope: 'CAPITAL_CONTRIBUTIONS',
        total_contributions: total,
        by_member: [...byMember.values()].sort((left, right) =>
          left.member_name.localeCompare(right.member_name),
        ),
      };
    },

    async dashboard({ profile, query }) {
      const settings = await loadSettings(db);
      const { from, to } = resolveRange(query, settings.timezone);
      const isCashier = profile.role === 'CASHIER';
      const cashierId = isCashier ? profile.id : undefined;
      const includeCost = !isCashier;

      const aggregate = await buildSalesData(db, {
        from,
        to,
        cashierId,
        includeCost,
      });

      const result = {
        from,
        to,
        timezone: settings.timezone,
        currency: 'IDR',
        scope: 'SALES_LEDGER',
        role_scope: isCashier ? 'OWN' : 'ALL',
        summary: aggregate.summary,
        series: aggregate.series,
        payment_breakdown: aggregate.payment_breakdown,
        top_products: aggregate.products.slice(0, 5),
        alerts: {
          inventory_mode: settings.inventory_mode,
          low_stock_count:
            settings.inventory_mode === 'ENABLED' && !isCashier
              ? await countLowStockItems(db)
              : null,
        },
      };

      if (!isCashier) {
        const expenseRows = await listExpenseEvents(db, { from, to });
        result.expenses = {
          ...aggregateExpenses(expenseRows, { from, to }),
          scope: 'POSTED_EXPENSE_EVENTS',
        };
      }

      return result;
    },

    async exportCsv({ query }) {
      const settings = await loadSettings(db);
      const { from, to } = resolveRange(query, settings.timezone);

      if (query.report === 'sales') {
        const aggregate = await buildSalesData(db, {
          from,
          to,
          paymentMethod: query.payment_method,
          includeCost: true,
        });
        const report = salesReportPayload({ from, to, settings, aggregate });
        return {
          filename: `tea-time-sales-${from}-${to}.csv`,
          csv: csvForSales(report),
        };
      }

      if (query.report === 'profit-loss') {
        const aggregate = await buildSalesData(db, { from, to, includeCost: true });
        const expenseRows = await listExpenseEvents(db, { from, to });
        const expenseTotals = aggregateExpenses(expenseRows, { from, to });
        const grossProfit = aggregate.summary.gross_profit;
        const netProfit =
          grossProfit === null
            ? null
            : grossProfit - expenseTotals.operating_expenses - expenseTotals.other_expenses;
        const report = {
          from,
          to,
          timezone: settings.timezone,
          scope: 'SALES_LEDGER_EXPENSES',
          costing_method: settings.costing_method,
          net_sales: aggregate.summary.net_sales,
          cost_of_goods: aggregate.summary.total_hpp,
          gross_profit: grossProfit,
          operating_expenses: expenseTotals.operating_expenses,
          other_income: 0,
          other_expenses: expenseTotals.other_expenses,
          net_profit: netProfit,
        };
        return {
          filename: `tea-time-profit-loss-${from}-${to}.csv`,
          csv: csvForProfitLoss(report),
        };
      }

      if (query.report === 'cash-flow') {
        const cashFlow = await this.cashFlow({
          query: { from, to, account_id: query.account_id },
        });
        return {
          filename: `tea-time-cash-flow-${from}-${to}.csv`,
          csv: csvForCashFlow(cashFlow),
        };
      }

      if (query.report === 'capital') {
        const capital = await this.capital({
          query: { from, to, member_id: query.member_id },
        });
        return {
          filename: `tea-time-capital-${from}-${to}.csv`,
          csv: csvForCapital(capital),
        };
      }

      throw errors.invalidRequest('Tipe laporan export tidak dikenal');
    },
  };
}
