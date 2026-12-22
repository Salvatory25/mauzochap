/**
 * MAUZO AI — Trusted Business Intelligence Calculation & Security Engine
 *
 * Pure TypeScript module (zero Deno/browser runtime dependencies) shared by:
 *   1. `supabase/functions/mauzo-ai/index.ts` (Production Supabase Edge Function)
 *   2. `tests/unit/MauzoAiAssistant.test.tsx` (Automated financial & security tests)
 *
 * Security & Accounting Guarantees:
 *   - Every financial figure is computed deterministically here — NEVER guessed by Gemini.
 *   - Qualifying revenue strictly uses `sales.status === 'completed'`.
 *   - Proforma (`pending`) and voided/returned (`cancelled`) sales are tracked separately.
 *   - Gross Profit = Completed Revenue - COGS (`sale_items.quantity * products.cost`).
 *   - Net Profit = Gross Profit - Operating Expenses (`expenses.amount`).
 *   - Products with missing/zero purchase cost (`cost <= 0`) are explicitly flagged so
 *     profit limitations are transparently surfaced rather than overstated silently.
 *   - Role-based access control restricts profit, expense, cost, and debt data to
 *     `admin`, `owner`, `manager`, and `super_admin`.
 */

export type AppRole = "admin" | "manager" | "cashier" | "owner" | "super_admin";

export type MauzoAiToolName =
  | "get_sales_summary"
  | "get_sales_by_period"
  | "compare_sales_periods"
  | "get_top_products"
  | "get_low_stock_products"
  | "get_inventory_summary"
  | "get_expense_summary"
  | "get_profit_summary"
  | "get_debt_summary"
  | "get_business_performance";

export const APPROVED_TOOL_NAMES: readonly MauzoAiToolName[] = [
  "get_sales_summary",
  "get_sales_by_period",
  "compare_sales_periods",
  "get_top_products",
  "get_low_stock_products",
  "get_inventory_summary",
  "get_expense_summary",
  "get_profit_summary",
  "get_debt_summary",
  "get_business_performance",
] as const;

export const FINANCIAL_RESTRICTED_TOOLS: readonly MauzoAiToolName[] = [
  "get_expense_summary",
  "get_profit_summary",
  "get_debt_summary",
] as const;

export const DEFAULT_TIMEZONE = "Africa/Dar_es_Salaam";
export const DEFAULT_CURRENCY = "TZS";
export const MAX_PROMPT_CHARS = 2000;
export const MAX_DATE_SPAN_DAYS = 366;

export interface StructuredMetricCard {
  label: string;
  value: string;
  sublabel?: string;
  trend?: "up" | "down" | "neutral";
  tone?: "default" | "positive" | "warning" | "danger";
}

export interface StructuredTablePayload {
  title: string;
  columns: string[];
  rows: Array<Array<string | number>>;
}

export interface StructuredChartPoint {
  label: string;
  value: number;
  secondaryValue?: number;
}

export interface StructuredChartPayload {
  title: string;
  valueLabel: string;
  secondaryLabel?: string;
  points: StructuredChartPoint[];
}

export interface MauzoAiStructuredPayload {
  cards?: StructuredMetricCard[];
  tables?: StructuredTablePayload[];
  chart?: StructuredChartPayload;
  limitations?: string[];
  periodLabel?: string;
}

// ============================================================================
// 1. ROLE & INPUT VALIDATION
// ============================================================================

export function canAccessFinancialIntelligence(roles: readonly string[]): boolean {
  return roles.some((r) =>
    r === "admin" || r === "owner" || r === "manager" || r === "super_admin",
  );
}

export function assertToolPermission(
  toolName: string,
  roles: readonly string[],
): { allowed: true } | { allowed: false; code: string; message: string } {
  if (!APPROVED_TOOL_NAMES.includes(toolName as MauzoAiToolName)) {
    return {
      allowed: false,
      code: "UNAPPROVED_TOOL",
      message: `Tool '${toolName}' is not an approved read-only Mauzo AI tool.`,
    };
  }

  if (
    FINANCIAL_RESTRICTED_TOOLS.includes(toolName as MauzoAiToolName) &&
    !canAccessFinancialIntelligence(roles)
  ) {
    return {
      allowed: false,
      code: "INSUFFICIENT_ROLE_PERMISSIONS",
      message:
        "Permission restricted: Financial, profit, expense, and debt reports are only available to Business Owners, Admins, and Managers.",
    };
  }

  return { allowed: true };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SQL_DANGER_RE = /(?:--|\/\*|\*\/|;\s*(?:drop|delete|truncate|alter|update|insert|grant|revoke)\b)/i;

export function validateUserPrompt(rawPrompt: unknown): {
  valid: boolean;
  sanitized: string;
  error?: string;
} {
  if (typeof rawPrompt !== "string") {
    return { valid: false, sanitized: "", error: "Message must be a text string." };
  }
  const trimmed = rawPrompt.trim();
  if (!trimmed) {
    return { valid: false, sanitized: "", error: "Message cannot be empty." };
  }
  if (trimmed.length > MAX_PROMPT_CHARS) {
    return {
      valid: false,
      sanitized: trimmed.slice(0, MAX_PROMPT_CHARS),
      error: `Message exceeds maximum length of ${MAX_PROMPT_CHARS} characters.`,
    };
  }
  return { valid: true, sanitized: trimmed };
}

export function detectLanguage(text: string): "sw" | "en" {
  const lower = text.toLowerCase();
  const swahiliMarkers = [
    "habari",
    "mambo",
    "vipi",
    "nimeuza",
    "mauzo",
    "leo",
    "jana",
    "wiki",
    "mwezi",
    "mwaka",
    "bidhaa",
    "faida",
    "hasara",
    "matumizi",
    "madeni",
    "deni",
    "wateja",
    "stoo",
    "stock",
    "kiasi",
    "gani",
    "nipe",
    "muhtasari",
    "biashara",
    "ushauri",
    "linganisha",
    "zimekaribia",
    "kuisha",
    "haziuziki",
    "imeendaje",
    "na jana",
    "je",
    "asante",
  ];
  let swHits = 0;
  for (const word of swahiliMarkers) {
    if (lower.includes(word)) swHits += 1;
  }
  return swHits >= 1 ? "sw" : "en";
}

// ============================================================================
// 2. TIMEZONE-AWARE DATE RESOLUTION (EAT / UTC+3 DEFAULT)
// ============================================================================

export function getLocalDateString(now: Date = new Date(), timeZone: string = DEFAULT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function getReferenceDates(now: Date = new Date(), timeZone: string = DEFAULT_TIMEZONE) {
  const today = getLocalDateString(now, timeZone);
  const yesterday = addDaysIso(today, -1);

  const [y, m, d] = today.split("-").map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  // Monday as start of business week in Tanzania (1 = Mon ... 0 = Sun -> 6 days back)
  const dayOfWeek = utcDate.getUTCDay();
  const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const thisWeekStart = addDaysIso(today, -daysSinceMonday);
  const lastWeekEnd = addDaysIso(thisWeekStart, -1);
  const lastWeekStart = addDaysIso(lastWeekEnd, -6);

  const thisMonthStart = `${today.slice(0, 7)}-01`;
  const prevMonthLastDate = addDaysIso(thisMonthStart, -1);
  const lastMonthStart = `${prevMonthLastDate.slice(0, 7)}-01`;
  const lastMonthEnd = prevMonthLastDate;
  const thisYearStart = `${today.slice(0, 4)}-01-01`;

  return {
    today,
    yesterday,
    thisWeekStart,
    lastWeekStart,
    lastWeekEnd,
    thisMonthStart,
    lastMonthStart,
    lastMonthEnd,
    thisYearStart,
    last30DaysStart: addDaysIso(today, -29),
  };
}

/**
 * Validates `start_date` and `end_date` (`YYYY-MM-DD`) and converts them to exact
 * East Africa Time (`+03:00`) ISO timestamps for PostgreSQL `TIMESTAMPTZ` range queries.
 */
export function validateAndBuildDateRange(
  startDateInput: unknown,
  endDateInput: unknown,
  fallbackToday: string = getLocalDateString(),
):
  | {
      ok: true;
      startDate: string;
      endDate: string;
      startIsoUtcOffset: string;
      endIsoUtcOffset: string;
      daySpan: number;
    }
  | { ok: false; error: string } {
  const startDate =
    typeof startDateInput === "string" && startDateInput.trim()
      ? startDateInput.trim()
      : fallbackToday;
  const endDate =
    typeof endDateInput === "string" && endDateInput.trim()
      ? endDateInput.trim()
      : startDate;

  if (SQL_DANGER_RE.test(startDate) || SQL_DANGER_RE.test(endDate)) {
    return { ok: false, error: "Invalid characters in date parameter." };
  }

  if (!ISO_DATE_RE.test(startDate) || !ISO_DATE_RE.test(endDate)) {
    return {
      ok: false,
      error: "Dates must use YYYY-MM-DD format (for example, 2026-12-14).",
    };
  }

  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);

  if (Number.isNaN(startUtc) || Number.isNaN(endUtc)) {
    return { ok: false, error: "Invalid calendar date supplied." };
  }

  // Verify calendar rollover didn't happen (e.g. 2026-02-31)
  const checkStart = new Date(startUtc).toISOString().slice(0, 10);
  const checkEnd = new Date(endUtc).toISOString().slice(0, 10);
  if (checkStart !== startDate || checkEnd !== endDate) {
    return { ok: false, error: "Non-existent calendar date supplied." };
  }

  if (startUtc > endUtc) {
    return {
      ok: false,
      error: `start_date (${startDate}) cannot be after end_date (${endDate}).`,
    };
  }

  const daySpan = Math.floor((endUtc - startUtc) / 86_400_000) + 1;
  if (daySpan > MAX_DATE_SPAN_DAYS) {
    return {
      ok: false,
      error: `Date range (${daySpan} days) exceeds the maximum allowed window of ${MAX_DATE_SPAN_DAYS} days.`,
    };
  }

  return {
    ok: true,
    startDate,
    endDate,
    startIsoUtcOffset: `${startDate}T00:00:00.000+03:00`,
    endIsoUtcOffset: `${endDate}T23:59:59.999+03:00`,
    daySpan,
  };
}

export function formatCurrencyTZS(amount: number, currency: string = DEFAULT_CURRENCY): string {
  const rounded = Math.round(Number(amount) || 0);
  return `${currency} ${rounded.toLocaleString("en-US")}`;
}

// ============================================================================
// 3. TRUSTED FINANCIAL & INVENTORY CALCULATIONS
// ============================================================================

export interface RawSaleRecord {
  id: string;
  total: number;
  subtotal: number;
  discount: number;
  tax: number;
  amount_paid?: number;
  payment_method: string;
  status: string;
  created_at: string;
  branch_id?: string | null;
}

export interface RawSaleItemRecord {
  sale_id: string;
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface RawProductRecord {
  id: string;
  name: string;
  sku?: string | null;
  price: number;
  cost: number;
  stock_quantity: number;
  low_stock_threshold: number;
  is_active: boolean;
  unit?: string | null;
}

export interface RawExpenseRecord {
  id: string;
  category: string;
  description?: string | null;
  amount: number;
  expense_date: string;
}

export interface RawCustomerRecord {
  id: string;
  name: string;
  phone?: string | null;
  balance: number;
}

export interface RawInvoiceRecord {
  id: string;
  invoice_number?: string | null;
  total_amount: number;
  amount_paid: number;
  balance: number;
  payment_status: string;
  created_at: string;
}

export interface RawSupplierRecord {
  id: string;
  name: string;
  phone?: string | null;
  balance: number;
}

export interface RawBatchRecord {
  product_id: string;
  batch_number: string;
  expiry_date: string;
  stock_quantity: number;
}

export interface SalesSummaryResult {
  qualifying_revenue: number;
  gross_subtotal: number;
  total_discounts: number;
  total_tax: number;
  completed_transactions: number;
  average_order_value: number;
  by_payment_method: Record<string, { count: number; total: number }>;
  cancelled_transactions: number;
  cancelled_value: number;
  pending_proforma_transactions: number;
  pending_proforma_value: number;
  completed_sale_ids: string[];
}

export function computeSalesSummary(sales: readonly RawSaleRecord[]): SalesSummaryResult {
  let qualifyingRevenue = 0;
  let grossSubtotal = 0;
  let totalDiscounts = 0;
  let totalTax = 0;
  let completedTransactions = 0;
  let cancelledTransactions = 0;
  let cancelledValue = 0;
  let pendingTransactions = 0;
  let pendingValue = 0;
  const byPaymentMethod: Record<string, { count: number; total: number }> = {};
  const completedSaleIds: string[] = [];

  for (const s of sales) {
    const total = Number(s.total) || 0;
    const subtotal = Number(s.subtotal) || 0;
    const discount = Number(s.discount) || 0;
    const tax = Number(s.tax) || 0;

    if (s.status === "completed") {
      qualifyingRevenue += total;
      grossSubtotal += subtotal;
      totalDiscounts += discount;
      totalTax += tax;
      completedTransactions += 1;
      completedSaleIds.push(s.id);

      const method = s.payment_method || "cash";
      if (!byPaymentMethod[method]) {
        byPaymentMethod[method] = { count: 0, total: 0 };
      }
      byPaymentMethod[method].count += 1;
      byPaymentMethod[method].total += total;
    } else if (s.status === "cancelled") {
      cancelledTransactions += 1;
      cancelledValue += total;
    } else if (s.status === "pending") {
      pendingTransactions += 1;
      pendingValue += total;
    }
  }

  const averageOrderValue =
    completedTransactions > 0 ? Math.round(qualifyingRevenue / completedTransactions) : 0;

  return {
    qualifying_revenue: Math.round(qualifyingRevenue),
    gross_subtotal: Math.round(grossSubtotal),
    total_discounts: Math.round(totalDiscounts),
    total_tax: Math.round(totalTax),
    completed_transactions: completedTransactions,
    average_order_value: averageOrderValue,
    by_payment_method: byPaymentMethod,
    cancelled_transactions: cancelledTransactions,
    cancelled_value: Math.round(cancelledValue),
    pending_proforma_transactions: pendingTransactions,
    pending_proforma_value: Math.round(pendingValue),
    completed_sale_ids: completedSaleIds,
  };
}

export function computeSalesByPeriod(
  sales: readonly RawSaleRecord[],
  granularity: "day" | "week" | "month" = "day",
  timeZone: string = DEFAULT_TIMEZONE,
) {
  const buckets = new Map<string, { period: string; revenue: number; transactions: number }>();

  for (const s of sales) {
    if (s.status !== "completed") continue;
    const dt = new Date(s.created_at);
    const localDay = getLocalDateString(dt, timeZone);

    let key = localDay;
    if (granularity === "month") {
      key = localDay.slice(0, 7);
    } else if (granularity === "week") {
      const [y, m, d] = localDay.split("-").map(Number);
      const u = new Date(Date.UTC(y, m - 1, d));
      const dow = u.getUTCDay();
      const sinceMon = dow === 0 ? 6 : dow - 1;
      key = addDaysIso(localDay, -sinceMon);
    }

    const existing = buckets.get(key) ?? { period: key, revenue: 0, transactions: 0 };
    existing.revenue += Number(s.total) || 0;
    existing.transactions += 1;
    buckets.set(key, existing);
  }

  const series = Array.from(buckets.values())
    .map((b) => ({
      period: b.period,
      revenue: Math.round(b.revenue),
      transactions: b.transactions,
      average_order_value: b.transactions > 0 ? Math.round(b.revenue / b.transactions) : 0,
    }))
    .sort((a, b) => a.period.localeCompare(b.period));

  let bestPeriod: (typeof series)[number] | null = null;
  let lowestPeriod: (typeof series)[number] | null = null;

  for (const item of series) {
    if (!bestPeriod || item.revenue > bestPeriod.revenue) bestPeriod = item;
    if (!lowestPeriod || item.revenue < lowestPeriod.revenue) lowestPeriod = item;
  }

  let trendDirection: "increasing" | "decreasing" | "flat" | "insufficient_data" =
    "insufficient_data";
  if (series.length >= 2) {
    const mid = Math.floor(series.length / 2);
    const firstHalfAvg =
      series.slice(0, mid).reduce((acc, x) => acc + x.revenue, 0) / Math.max(mid, 1);
    const secondHalfAvg =
      series.slice(mid).reduce((acc, x) => acc + x.revenue, 0) /
      Math.max(series.length - mid, 1);
    if (secondHalfAvg > firstHalfAvg * 1.05) trendDirection = "increasing";
    else if (secondHalfAvg < firstHalfAvg * 0.95) trendDirection = "decreasing";
    else trendDirection = "flat";
  }

  return {
    granularity,
    periods_count: series.length,
    series,
    best_performing_period: bestPeriod,
    lowest_performing_period: lowestPeriod,
    trend_direction: trendDirection,
  };
}

export function computeSalesComparison(
  periodA: SalesSummaryResult,
  periodB: SalesSummaryResult,
) {
  const revenueDiff = periodA.qualifying_revenue - periodB.qualifying_revenue;
  const revenuePctChange =
    periodB.qualifying_revenue > 0
      ? Number(((revenueDiff / periodB.qualifying_revenue) * 100).toFixed(1))
      : periodA.qualifying_revenue > 0
        ? 100
        : 0;

  const txDiff = periodA.completed_transactions - periodB.completed_transactions;
  const txPctChange =
    periodB.completed_transactions > 0
      ? Number(((txDiff / periodB.completed_transactions) * 100).toFixed(1))
      : periodA.completed_transactions > 0
        ? 100
        : 0;

  const aovDiff = periodA.average_order_value - periodB.average_order_value;

  return {
    revenue_difference: revenueDiff,
    revenue_percent_change: revenuePctChange,
    transactions_difference: txDiff,
    transactions_percent_change: txPctChange,
    average_order_value_difference: aovDiff,
    direction: revenueDiff > 0 ? "up" : revenueDiff < 0 ? "down" : "flat",
  };
}

export function computeTopProducts(
  completedSaleItems: readonly RawSaleItemRecord[],
  productMap: ReadonlyMap<string, RawProductRecord>,
  stockMap: ReadonlyMap<string, number>,
  options: {
    sortBy?: "revenue" | "quantity" | "gross_profit";
    limit?: number;
    includeFinancials?: boolean;
  } = {},
) {
  const includeFinancials = options.includeFinancials ?? false;
  const requestedSort = options.sortBy ?? "revenue";
  const effectiveSort =
    requestedSort === "gross_profit" && !includeFinancials ? "revenue" : requestedSort;
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 25);

  const grouped = new Map<
    string,
    {
      key: string;
      product_id: string | null;
      product_name: string;
      quantity_sold: number;
      revenue: number;
      cogs: number;
      has_missing_cost: boolean;
    }
  >();

  for (const item of completedSaleItems) {
    const key = item.product_id || `name:${item.product_name}`;
    const prod = item.product_id ? productMap.get(item.product_id) : undefined;
    const unitCost = prod ? Number(prod.cost) || 0 : 0;
    const qty = Number(item.quantity) || 0;
    const lineRevenue = Number(item.line_total) || qty * (Number(item.unit_price) || 0);
    const missingCost = !prod || unitCost <= 0;

    const existing = grouped.get(key) ?? {
      key,
      product_id: item.product_id,
      product_name: prod?.name || item.product_name,
      quantity_sold: 0,
      revenue: 0,
      cogs: 0,
      has_missing_cost: false,
    };

    existing.quantity_sold += qty;
    existing.revenue += lineRevenue;
    existing.cogs += qty * unitCost;
    if (missingCost) existing.has_missing_cost = true;
    grouped.set(key, existing);
  }

  const list = Array.from(grouped.values()).map((entry) => {
    const currentStock = entry.product_id
      ? (stockMap.get(entry.product_id) ??
        productMap.get(entry.product_id)?.stock_quantity ??
        0)
      : null;
    const grossProfit = Math.round(entry.revenue - entry.cogs);
    const grossMarginPct =
      entry.revenue > 0 ? Number(((grossProfit / entry.revenue) * 100).toFixed(1)) : 0;

    if (!includeFinancials) {
      return {
        product_id: entry.product_id,
        product_name: entry.product_name,
        quantity_sold: entry.quantity_sold,
        revenue: Math.round(entry.revenue),
        current_stock: currentStock,
      };
    }

    return {
      product_id: entry.product_id,
      product_name: entry.product_name,
      quantity_sold: entry.quantity_sold,
      revenue: Math.round(entry.revenue),
      estimated_cogs: Math.round(entry.cogs),
      estimated_gross_profit: grossProfit,
      gross_margin_pct: grossMarginPct,
      has_missing_cost: entry.has_missing_cost,
      current_stock: currentStock,
    };
  });

  list.sort((a, b) => {
    if (effectiveSort === "quantity") return b.quantity_sold - a.quantity_sold;
    if (effectiveSort === "gross_profit" && "estimated_gross_profit" in a && "estimated_gross_profit" in b) {
      return (b.estimated_gross_profit ?? 0) - (a.estimated_gross_profit ?? 0);
    }
    return b.revenue - a.revenue;
  });

  return {
    sorted_by: effectiveSort,
    total_distinct_products_sold: list.length,
    products: list.slice(0, limit),
  };
}

export function computeLowStockReport(
  products: readonly RawProductRecord[],
  stockMap: ReadonlyMap<string, number>,
  soldLast30DaysMap: ReadonlyMap<string, number>,
  batches: readonly RawBatchRecord[] = [],
  todayIso: string = getLocalDateString(),
  limit: number = 20,
) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const outOfStock: Array<{
    product_id: string;
    name: string;
    sku: string | null;
    current_stock: number;
    threshold: number;
    sold_last_30_days: number;
    suggested_restock_qty: number;
  }> = [];
  const lowStock: typeof outOfStock = [];

  for (const p of products) {
    if (!p.is_active) continue;
    const stock = stockMap.has(p.id) ? (stockMap.get(p.id) ?? 0) : Number(p.stock_quantity) || 0;
    const threshold = Math.max(Number(p.low_stock_threshold) || 0, 0);
    const sold30 = soldLast30DaysMap.get(p.id) ?? 0;
    const dailyVelocity = sold30 / 30;
    // Suggest enough stock for 14 days of sales + safety threshold
    const targetStock = Math.max(Math.ceil(dailyVelocity * 14) + threshold, threshold * 2, 5);
    const suggestedRestock = Math.max(targetStock - stock, 0);

    const item = {
      product_id: p.id,
      name: p.name,
      sku: p.sku ?? null,
      current_stock: stock,
      threshold,
      sold_last_30_days: sold30,
      suggested_restock_qty: suggestedRestock,
    };

    if (stock <= 0) {
      outOfStock.push(item);
    } else if (stock <= threshold) {
      lowStock.push(item);
    }
  }

  // Prioritize items that actually sell fastest first!
  outOfStock.sort((a, b) => b.sold_last_30_days - a.sold_last_30_days);
  lowStock.sort((a, b) => a.current_stock - b.current_stock || b.sold_last_30_days - a.sold_last_30_days);

  const soonCutoff = addDaysIso(todayIso, 30);
  const productMap = new Map(products.map((p) => [p.id, p]));
  const expiringBatches = batches
    .filter((b) => Number(b.stock_quantity) > 0 && b.expiry_date && b.expiry_date <= soonCutoff)
    .map((b) => ({
      product_id: b.product_id,
      product_name: productMap.get(b.product_id)?.name ?? "Unknown Product",
      batch_number: b.batch_number,
      expiry_date: b.expiry_date,
      stock_quantity: b.stock_quantity,
      status: b.expiry_date < todayIso ? "expired" : "expiring_within_30_days",
    }))
    .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date));

  return {
    out_of_stock_total_count: outOfStock.length,
    low_stock_total_count: lowStock.length,
    out_of_stock_items: outOfStock.slice(0, safeLimit),
    low_stock_items: lowStock.slice(0, safeLimit),
    expiring_or_expired_batches: expiringBatches.slice(0, 15),
  };
}

export function computeInventorySummary(
  products: readonly RawProductRecord[],
  stockMap: ReadonlyMap<string, number>,
  soldInWindowMap: ReadonlyMap<string, number>,
  options: {
    slowMovingDays?: number;
    includeFinancials?: boolean;
    limit?: number;
  } = {},
) {
  const includeFinancials = options.includeFinancials ?? false;
  const slowMovingDays = Math.min(Math.max(Number(options.slowMovingDays) || 30, 7), 180);
  const limit = Math.min(Math.max(Number(options.limit) || 15, 1), 30);

  let activeSkuCount = 0;
  let totalUnitsInStock = 0;
  let outOfStockCount = 0;
  let lowStockCount = 0;
  let totalRetailValuation = 0;
  let totalCostValuation = 0;
  let skusMissingCostCount = 0;

  const slowMovingItems: Array<{
    product_id: string;
    name: string;
    current_stock: number;
    retail_value: number;
    units_sold_in_period: number;
  }> = [];

  for (const p of products) {
    if (!p.is_active) continue;
    activeSkuCount += 1;
    const stock = stockMap.has(p.id) ? (stockMap.get(p.id) ?? 0) : Number(p.stock_quantity) || 0;
    const price = Number(p.price) || 0;
    const cost = Number(p.cost) || 0;
    const threshold = Math.max(Number(p.low_stock_threshold) || 0, 0);

    if (stock <= 0) {
      outOfStockCount += 1;
    } else {
      totalUnitsInStock += stock;
      totalRetailValuation += stock * price;
      totalCostValuation += stock * cost;
      if (cost <= 0) skusMissingCostCount += 1;
      if (stock <= threshold) lowStockCount += 1;
    }

    const soldQty = soldInWindowMap.get(p.id) ?? 0;
    if (stock > 0 && soldQty === 0) {
      slowMovingItems.push({
        product_id: p.id,
        name: p.name,
        current_stock: stock,
        retail_value: Math.round(stock * price),
        units_sold_in_period: 0,
      });
    }
  }

  slowMovingItems.sort((a, b) => b.retail_value - a.retail_value);

  return {
    active_sku_count: activeSkuCount,
    total_units_in_stock: totalUnitsInStock,
    out_of_stock_count: outOfStockCount,
    low_stock_count: lowStockCount,
    slow_moving_window_days: slowMovingDays,
    slow_moving_total_count: slowMovingItems.length,
    slow_moving_products: slowMovingItems.slice(0, limit),
    estimated_retail_valuation: Math.round(totalRetailValuation),
    ...(includeFinancials
      ? {
          estimated_cost_valuation: Math.round(totalCostValuation),
          potential_gross_margin_in_stock: Math.round(totalRetailValuation - totalCostValuation),
          stocked_skus_with_zero_cost: skusMissingCostCount,
        }
      : {}),
  };
}

export function computeExpenseSummary(expenses: readonly RawExpenseRecord[]) {
  let totalExpenses = 0;
  const byCategoryMap = new Map<string, { category: string; total: number; count: number }>();

  for (const e of expenses) {
    const amt = Number(e.amount) || 0;
    totalExpenses += amt;
    const cat = (e.category || "Uncategorized").trim();
    const existing = byCategoryMap.get(cat) ?? { category: cat, total: 0, count: 0 };
    existing.total += amt;
    existing.count += 1;
    byCategoryMap.set(cat, existing);
  }

  const byCategory = Array.from(byCategoryMap.values())
    .map((c) => ({
      category: c.category,
      total: Math.round(c.total),
      count: c.count,
      share_pct: totalExpenses > 0 ? Number(((c.total / totalExpenses) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.total - a.total);

  const largestExpenses = [...expenses]
    .sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0))
    .slice(0, 8)
    .map((e) => ({
      category: e.category,
      description: e.description ?? null,
      amount: Math.round(Number(e.amount) || 0),
      expense_date: e.expense_date,
    }));

  return {
    total_expenses: Math.round(totalExpenses),
    expense_entries_count: expenses.length,
    by_category: byCategory,
    largest_expenses: largestExpenses,
  };
}

export function computeProfitSummary(
  salesSummary: SalesSummaryResult,
  completedSaleItems: readonly RawSaleItemRecord[],
  productMap: ReadonlyMap<string, RawProductRecord>,
  expenseSummary: { total_expenses: number; expense_entries_count: number },
) {
  let cogs = 0;
  let zeroCostItemsCount = 0;
  let revenueFromZeroCostItems = 0;
  const zeroCostProductNames = new Set<string>();

  for (const item of completedSaleItems) {
    const prod = item.product_id ? productMap.get(item.product_id) : undefined;
    const qty = Number(item.quantity) || 0;
    const unitCost = prod ? Number(prod.cost) || 0 : 0;
    const lineRevenue = Number(item.line_total) || qty * (Number(item.unit_price) || 0);

    if (!prod || unitCost <= 0) {
      zeroCostItemsCount += 1;
      revenueFromZeroCostItems += lineRevenue;
      zeroCostProductNames.add(prod?.name || item.product_name);
    } else {
      cogs += qty * unitCost;
    }
  }

  const revenue = salesSummary.qualifying_revenue;
  const roundedCogs = Math.round(cogs);
  const grossProfit = Math.round(revenue - roundedCogs);
  const operatingExpenses = expenseSummary.total_expenses;
  const netProfit = Math.round(grossProfit - operatingExpenses);
  const cashflowSurplus = Math.round(revenue - operatingExpenses);

  const grossMarginPct =
    revenue > 0 ? Number(((grossProfit / revenue) * 100).toFixed(1)) : 0;
  const netMarginPct =
    revenue > 0 ? Number(((netProfit / revenue) * 100).toFixed(1)) : 0;

  const limitations: string[] = [];
  if (zeroCostProductNames.size > 0) {
    limitations.push(
      `${zeroCostProductNames.size} sold product(s) (${Array.from(zeroCostProductNames).slice(0, 5).join(", ")}) have no purchase cost (cost = 0) recorded in Products, covering ${formatCurrencyTZS(revenueFromZeroCostItems)} of sales. COGS uses current product cost, so Gross and Net Profit may be overstated until product buying costs are entered.`,
    );
  }
  limitations.push(
    "Cost of goods sold is calculated from each product's recorded buying cost multiplied by sold quantity on completed sales; cancelled/voided sales and pending proforma invoices are excluded from revenue.",
  );

  return {
    qualifying_revenue: revenue,
    gross_sales_before_discount: salesSummary.gross_subtotal,
    total_discounts: salesSummary.total_discounts,
    cancelled_transactions_excluded: salesSummary.cancelled_transactions,
    cancelled_value_excluded: salesSummary.cancelled_value,
    estimated_cogs: roundedCogs,
    gross_profit: grossProfit,
    gross_margin_pct: grossMarginPct,
    operating_expenses: operatingExpenses,
    net_profit: netProfit,
    net_margin_pct: netMarginPct,
    revenue_minus_expenses_cashflow: cashflowSurplus,
    products_missing_cost_count: zeroCostProductNames.size,
    sale_lines_missing_cost_count: zeroCostItemsCount,
    revenue_from_missing_cost_products: Math.round(revenueFromZeroCostItems),
    accounting_notes_and_limitations: limitations,
  };
}

export function computeDebtSummary(
  customers: readonly RawCustomerRecord[],
  openInvoices: readonly RawInvoiceRecord[],
  suppliers: readonly RawSupplierRecord[],
  limit: number = 15,
) {
  const safeLimit = Math.min(Math.max(Number(limit) || 15, 1), 30);

  const debtors = customers
    .filter((c) => (Number(c.balance) || 0) > 0)
    .map((c) => ({
      customer_id: c.id,
      name: c.name,
      phone: c.phone ?? null,
      balance_owed: Math.round(Number(c.balance) || 0),
    }))
    .sort((a, b) => b.balance_owed - a.balance_owed);

  const totalCustomerDebt = debtors.reduce((acc, c) => acc + c.balance_owed, 0);

  const unpaidInvoices = openInvoices.filter((inv) => (Number(inv.balance) || 0) > 0);
  const totalUnpaidInvoicesBalance = Math.round(
    unpaidInvoices.reduce((acc, inv) => acc + (Number(inv.balance) || 0), 0),
  );

  const creditors = suppliers
    .filter((s) => (Number(s.balance) || 0) > 0)
    .map((s) => ({
      supplier_id: s.id,
      name: s.name,
      phone: s.phone ?? null,
      balance_payable: Math.round(Number(s.balance) || 0),
    }))
    .sort((a, b) => b.balance_payable - a.balance_payable);

  const totalSupplierPayables = creditors.reduce((acc, s) => acc + s.balance_payable, 0);

  return {
    total_customer_debt_receivable: totalCustomerDebt,
    customers_with_debt_count: debtors.length,
    top_debtor_customers: debtors.slice(0, safeLimit),
    unpaid_invoices_count: unpaidInvoices.length,
    unpaid_invoices_balance: totalUnpaidInvoicesBalance,
    total_supplier_payables: totalSupplierPayables,
    suppliers_owed_count: creditors.length,
    top_suppliers_owed: creditors.slice(0, safeLimit),
  };
}

// ============================================================================
// 4. USAGE QUOTA & API COST CONTROL
// ============================================================================

export interface QuotaLimits {
  isEnabled: boolean;
  packageTier: string;
  dailyLimit: number;
  monthlyLimit: number;
  perMinuteLimit: number;
}

export interface UsageSnapshot {
  lastMinuteCount: number;
  todayCount: number;
  monthCount: number;
}

export function resolvePackageQuotaDefaults(packageTier: string | null | undefined): {
  dailyLimit: number;
  monthlyLimit: number;
  perMinuteLimit: number;
} {
  const pkg = (packageTier || "trial").toLowerCase();
  if (pkg === "uhuru" || pkg === "zanzibar") {
    return { dailyLimit: 200, monthlyLimit: 3500, perMinuteLimit: 12 };
  }
  if (pkg === "serengeti") {
    return { dailyLimit: 100, monthlyLimit: 1500, perMinuteLimit: 10 };
  }
  if (pkg === "kilimanjaro") {
    return { dailyLimit: 50, monthlyLimit: 750, perMinuteLimit: 10 };
  }
  return { dailyLimit: 25, monthlyLimit: 300, perMinuteLimit: 8 };
}

export function evaluateQuotaLimits(
  limits: QuotaLimits,
  usage: UsageSnapshot,
  lang: "sw" | "en" = "sw",
):
  | { allowed: true; dailyRemaining: number; monthlyRemaining: number }
  | {
      allowed: false;
      status: "blocked" | "rate_limited" | "quota_exceeded";
      code: string;
      message: string;
    } {
  if (!limits.isEnabled) {
    return {
      allowed: false,
      status: "blocked",
      code: "AI_DISABLED_FOR_BUSINESS",
      message:
        lang === "sw"
          ? "Huduma ya MAUZO AI imezimwa kwa muda kwenye akaunti hii. Tafadhali wasiliana na msimamizi."
          : "MAUZO AI is currently paused for this business account. Please contact your administrator.",
    };
  }

  if (usage.lastMinuteCount >= limits.perMinuteLimit) {
    return {
      allowed: false,
      status: "rate_limited",
      code: "RATE_LIMIT_PER_MINUTE",
      message:
        lang === "sw"
          ? "Umetuma maombi mengi kwa haraka. Tafadhali subiri sekunde chache kisha ujaribu tena."
          : "You are sending requests too quickly. Please wait a few seconds and try again.",
    };
  }

  if (usage.todayCount >= limits.dailyLimit) {
    return {
      allowed: false,
      status: "quota_exceeded",
      code: "DAILY_QUOTA_EXCEEDED",
      message:
        lang === "sw"
          ? `Umefikia kikomo chako cha maombi ya MAUZO AI kwa siku ya leo (${limits.dailyLimit}/${limits.dailyLimit}). Kikomo chako kitaanza upya kesho saa 6:00 usiku (EAT).`
          : `You have reached today's MAUZO AI allowance (${limits.dailyLimit}/${limits.dailyLimit} requests). Your daily allowance resets at midnight EAT.`,
    };
  }

  if (usage.monthCount >= limits.monthlyLimit) {
    return {
      allowed: false,
      status: "quota_exceeded",
      code: "MONTHLY_QUOTA_EXCEEDED",
      message:
        lang === "sw"
          ? `Umefikia kikomo cha mwezi huu cha MAUZO AI (${limits.monthlyLimit} maombi) kwa kifurushi chako cha ${limits.packageTier.toUpperCase()}.`
          : `You have reached this month's MAUZO AI allowance (${limits.monthlyLimit} requests) for your ${limits.packageTier.toUpperCase()} plan.`,
    };
  }

  return {
    allowed: true,
    dailyRemaining: Math.max(limits.dailyLimit - usage.todayCount - 1, 0),
    monthlyRemaining: Math.max(limits.monthlyLimit - usage.monthCount - 1, 0),
  };
}

/**
 * Conservative USD cost estimate for Gemini Flash token consumption
 * ($0.30 / 1M input tokens, $2.50 / 1M output tokens conservative ceiling).
 */
export function estimateGeminiCostUsd(inputTokens: number, outputTokens: number): number {
  const inCost = (Math.max(inputTokens, 0) / 1_000_000) * 0.3;
  const outCost = (Math.max(outputTokens, 0) / 1_000_000) * 2.5;
  return Number((inCost + outCost).toFixed(6));
}

export function buildConversationTitle(firstPrompt: string): string {
  const cleaned = firstPrompt.replace(/\s+/g, " ").trim();
  if (!cleaned) return "Mazungumzo Mapya";
  return cleaned.length <= 54 ? cleaned : `${cleaned.slice(0, 51)}...`;
}

export interface FastPathToolPlan {
  toolName: MauzoAiToolName;
  args: Record<string, unknown>;
}

/**
 * Deterministic server-side intent pre-fetcher for high-frequency merchant questions.
 * Pre-executing the matching approved read-only tool before calling Gemini allows
 * Gemini 3.8 Flash (`thinking_level: "low"`) to answer in a SINGLE turn (~2s) instead
 * of two sequential LLM round-trips, while keeping all RBAC & tenant checks identical.
 */
export function detectFastPathToolIntent(
  prompt: string,
  refDates: ReturnType<typeof getReferenceDates>,
  isFinancialAuthorized: boolean,
): FastPathToolPlan | null {
  const q = prompt.toLowerCase().trim();

  // 1. Low stock / Restocking / Out of stock
  if (
    /\b(restock(?:ing)?|low[\s-]?stock|out[\s-]?of[\s-]?stock|running\s+out|need\s+to\s+order)\b/.test(q) ||
    /\b(zimekaribia\s+kuisha|zinakaribia\s+kuisha|zimeisha|kuongez(?:w)?a\s+stoo|kuagiza)\b/.test(q)
  ) {
    return { toolName: "get_low_stock_products", args: { limit: 15 } };
  }

  // 2. Slow-moving / Dead stock / Overall inventory summary
  if (
    /\b(slow[\s-]?moving|not\s+sold|dead\s+stock|inventory\s+summary|stock\s+value|inventory\s+value)\b/.test(q) ||
    /\b(haziuziki|hazijauzika|muhtasari\s+wa\s+stoo|thamani\s+ya\s+stoo)\b/.test(q)
  ) {
    return { toolName: "get_inventory_summary", args: { slow_moving_days: 30 } };
  }

  // 3. Best-selling / Top products
  if (
    /\b(best[\s-]?selling|top\s+products|selling\s+best|most\s+sold|most\s+profitable\s+product)\b/.test(q) ||
    /\b(bidhaa\s+zinazouzika|bidhaa\s+bora|zinazoongoza|zinanipa\s+faida\s+kubwa)\b/.test(q)
  ) {
    const wantsProfit = /profit|faida/.test(q) && isFinancialAuthorized;
    return {
      toolName: "get_top_products",
      args: {
        start_date: refDates.last30DaysStart,
        end_date: refDates.today,
        sort_by: wantsProfit ? "gross_profit" : "revenue",
        limit: 10,
      },
    };
  }

  // 4. Customer debts / Payables (Manager/Owner only)
  if (
    isFinancialAuthorized &&
    (/\b(debt|debts|owe|owing|receivable|unpaid\s+invoice)\b/.test(q) ||
      /\b(madeni|deni|wanaodaiwa|wanadaiwa|wadaiwa)\b/.test(q))
  ) {
    return { toolName: "get_debt_summary", args: { limit: 12 } };
  }

  // 5. Expenses (Manager/Owner only)
  if (
    isFinancialAuthorized &&
    (/\b(expense|expenses|spending|operating\s+cost)\b/.test(q) || /\b(matumizi|gharama)\b/.test(q)) &&
    !/\b(profit|faida|report|muhtasari)\b/.test(q)
  ) {
    const isToday = /\b(today|leo)\b/.test(q);
    return {
      toolName: "get_expense_summary",
      args: {
        start_date: isToday ? refDates.today : refDates.thisMonthStart,
        end_date: refDates.today,
      },
    };
  }

  // 6. Profit / Faida (Manager/Owner only)
  if (
    isFinancialAuthorized &&
    (/\b(profit|gross\s+profit|net\s+profit|margin)\b/.test(q) || /\b(faida|hasara)\b/.test(q))
  ) {
    const isToday = /\b(today|leo)\b/.test(q);
    const isWeek = /\b(week|wiki)\b/.test(q);
    const start = isToday
      ? refDates.today
      : isWeek
        ? refDates.thisWeekStart
        : refDates.thisMonthStart;
    return {
      toolName: "get_profit_summary",
      args: { start_date: start, end_date: refDates.today },
    };
  }

  // 7. Holistic Business Report / Summary
  if (
    /\b(business\s+report|business\s+summary|performance|how\s+is\s+my\s+business)\b/.test(q) ||
    /\b(muhtasari\s+wa\s+biashara|biashara\s+imeendaje|ripoti\s+ya\s+biashara)\b/.test(q)
  ) {
    const isToday = /\b(today|leo)\b/.test(q);
    const isMonth = /\b(month|mwezi)\b/.test(q);
    const start = isToday
      ? refDates.today
      : isMonth
        ? refDates.thisMonthStart
        : refDates.thisWeekStart;
    return {
      toolName: "get_business_performance",
      args: { start_date: start, end_date: refDates.today },
    };
  }

  // 8. Period Comparisons (today vs yesterday, this month vs last month)
  if (/\b(compare|linganisha)\b/.test(q)) {
    if (/\b(month|mwezi)\b/.test(q)) {
      return {
        toolName: "compare_sales_periods",
        args: {
          period_a_start: refDates.thisMonthStart,
          period_a_end: refDates.today,
          period_b_start: refDates.lastMonthStart,
          period_b_end: refDates.lastMonthEnd,
        },
      };
    }
    return {
      toolName: "compare_sales_periods",
      args: {
        period_a_start: refDates.today,
        period_a_end: refDates.today,
        period_b_start: refDates.yesterday,
        period_b_end: refDates.yesterday,
      },
    };
  }

  // 9. Direct Sales Questions (today, yesterday, this week, last week, this month, last month, this year)
  if (
    /\b(sold|sales|revenue|orders|transactions|earning|made\s+today)\b/.test(q) ||
    /\b(nimeuza|mauzo|mapato|miamala)\b/.test(q) ||
    /^\s*(na\s+jana\s+je\??|what\s+about\s+yesterday\??|how\s+about\s+yesterday\??|jana\s+je\??)\s*$/.test(q)
  ) {
    if (/\b(yesterday|jana)\b/.test(q)) {
      return {
        toolName: "get_sales_summary",
        args: { start_date: refDates.yesterday, end_date: refDates.yesterday },
      };
    }
    if (/\b(last\s+week|wiki\s+iliyopita)\b/.test(q)) {
      return {
        toolName: "get_sales_summary",
        args: { start_date: refDates.lastWeekStart, end_date: refDates.lastWeekEnd },
      };
    }
    if (/\b(this\s+week|wiki\s+hii|weekly)\b/.test(q)) {
      return {
        toolName: "get_sales_summary",
        args: { start_date: refDates.thisWeekStart, end_date: refDates.today },
      };
    }
    if (/\b(last\s+month|mwezi\s+uliopita)\b/.test(q)) {
      return {
        toolName: "get_sales_summary",
        args: { start_date: refDates.lastMonthStart, end_date: refDates.lastMonthEnd },
      };
    }
    if (/\b(this\s+month|mwezi\s+huu|monthly)\b/.test(q)) {
      return {
        toolName: "get_sales_summary",
        args: { start_date: refDates.thisMonthStart, end_date: refDates.today },
      };
    }
    if (/\b(this\s+year|mwaka\s+huu|annual|yearly)\b/.test(q)) {
      return {
        toolName: "get_sales_summary",
        args: { start_date: refDates.thisYearStart, end_date: refDates.today },
      };
    }
    return {
      toolName: "get_sales_summary",
      args: { start_date: refDates.today, end_date: refDates.today },
    };
  }

  return null;
}

