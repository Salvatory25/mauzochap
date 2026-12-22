import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  assertToolPermission,
  canAccessFinancialIntelligence,
  computeDebtSummary,
  computeExpenseSummary,
  computeInventorySummary,
  computeLowStockReport,
  computeProfitSummary,
  computeSalesByPeriod,
  computeSalesComparison,
  computeSalesSummary,
  computeTopProducts,
  detectFastPathToolIntent,
  detectLanguage,
  estimateGeminiCostUsd,
  evaluateQuotaLimits,
  getReferenceDates,
  resolvePackageQuotaDefaults,
  validateAndBuildDateRange,
  validateUserPrompt,
  type RawCustomerRecord,
  type RawExpenseRecord,
  type RawInvoiceRecord,
  type RawProductRecord,
  type RawSaleItemRecord,
  type RawSaleRecord,
  type RawSupplierRecord,
} from "../../supabase/functions/mauzo-ai/bi-engine";
import { MAUZO_AI_SUGGESTED_QUESTIONS } from "@/lib/mauzo-ai";
import { MauzoAiRouteContainer } from "@/routes/_authenticated/mauzo-ai";
import { AppShell } from "@/components/AppShell";
import { setLang } from "@/lib/i18n";

const mockNavigate = vi.fn();
let mockPathname = "/mauzo-ai";
let mockAuthState: any = {};

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  Link: ({ children, to, onClick, className }: any) => (
    <a href={typeof to === "string" ? to : "#"} onClick={onClick} className={className}>
      {children}
    </a>
  ),
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: mockPathname }),
}));

vi.mock("@/lib/use-auth", () => ({
  useAuth: () => mockAuthState,
}));

const mockInvoke = vi.fn();
const mockGetSession = vi.fn();
const mockFrom = vi.fn();
const mockRpc = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: () => mockGetSession(),
      signOut: vi.fn().mockResolvedValue({}),
    },
    functions: {
      invoke: (...args: any[]) => mockInvoke(...args),
    },
    from: (table: string) => mockFrom(table),
    rpc: (fn: string, args?: any) => mockRpc(fn, args),
  },
}));

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("MAUZO AI — Financial Accuracy & Business Intelligence Engine", () => {
  const syntheticProducts: RawProductRecord[] = [
    {
      id: "prod-sugar",
      name: "Kilombero Sugar 1kg",
      sku: "SUG-001",
      price: 3500,
      cost: 2800,
      stock_quantity: 4,
      low_stock_threshold: 10,
      is_active: true,
    },
    {
      id: "prod-oil",
      name: "Korie Cooking Oil 5L",
      sku: "OIL-005",
      price: 24000,
      cost: 19500,
      stock_quantity: 0,
      low_stock_threshold: 5,
      is_active: true,
    },
    {
      id: "prod-custom",
      name: "Gift Packaging Bag",
      sku: "BAG-001",
      price: 2000,
      cost: 0, // Intentionally zero cost to verify limitation detection
      stock_quantity: 50,
      low_stock_threshold: 10,
      is_active: true,
    },
    {
      id: "prod-dead",
      name: "Vintage Wall Clock",
      sku: "CLK-900",
      price: 45000,
      cost: 30000,
      stock_quantity: 6,
      low_stock_threshold: 2,
      is_active: true,
    },
  ];

  const productMap = new Map(syntheticProducts.map((p) => [p.id, p]));
  const branchStockMap = new Map<string, number>([
    ["prod-sugar", 4],
    ["prod-oil", 0],
    ["prod-custom", 50],
    ["prod-dead", 6],
  ]);

  const syntheticSales: RawSaleRecord[] = [
    {
      id: "sale-1",
      subtotal: 35000,
      discount: 1000,
      tax: 0,
      total: 34000,
      payment_method: "cash",
      status: "completed",
      created_at: "2026-12-14T09:15:00+03:00",
    },
    {
      id: "sale-2",
      subtotal: 50000,
      discount: 0,
      tax: 0,
      total: 50000,
      payment_method: "mobile_money",
      status: "completed",
      created_at: "2026-12-14T14:30:00+03:00",
    },
    {
      id: "sale-void",
      subtotal: 24000,
      discount: 0,
      tax: 0,
      total: 24000,
      payment_method: "cash",
      status: "cancelled",
      created_at: "2026-12-14T15:00:00+03:00",
    },
    {
      id: "sale-proforma",
      subtotal: 120000,
      discount: 0,
      tax: 0,
      total: 120000,
      payment_method: "credit",
      status: "pending",
      created_at: "2026-12-14T16:00:00+03:00",
    },
  ];

  const completedSaleItems: RawSaleItemRecord[] = [
    // sale-1: 10x Sugar @ 3500 (subtotal 35,000, 1,000 discount -> net 34,000), COGS = 10 * 2800 = 28,000
    {
      sale_id: "sale-1",
      product_id: "prod-sugar",
      product_name: "Kilombero Sugar 1kg",
      quantity: 10,
      unit_price: 3500,
      line_total: 35000,
    },
    // sale-2: 2x Oil @ 24000 (48,000, COGS = 2 * 19500 = 39,000) + 1x Gift Bag @ 2000 (cost = 0!)
    {
      sale_id: "sale-2",
      product_id: "prod-oil",
      product_name: "Korie Cooking Oil 5L",
      quantity: 2,
      unit_price: 24000,
      line_total: 48000,
    },
    {
      sale_id: "sale-2",
      product_id: "prod-custom",
      product_name: "Gift Packaging Bag",
      quantity: 1,
      unit_price: 2000,
      line_total: 2000,
    },
  ];

  const syntheticExpenses: RawExpenseRecord[] = [
    {
      id: "exp-1",
      category: "Electricity (LUKU)",
      description: "Shop prepaid meter",
      amount: 5000,
      expense_date: "2026-12-14T10:00:00+03:00",
    },
    {
      id: "exp-2",
      category: "Transport",
      description: "Boda delivery",
      amount: 3000,
      expense_date: "2026-12-14T12:00:00+03:00",
    },
  ];

  it("excludes cancelled and pending proforma sales from qualifying revenue while tracking them separately", () => {
    const summary = computeSalesSummary(syntheticSales);
    // Ground-truth completed revenue = 34,000 + 50,000 = 84,000
    expect(summary.qualifying_revenue).toBe(84000);
    expect(summary.gross_subtotal).toBe(85000);
    expect(summary.total_discounts).toBe(1000);
    expect(summary.completed_transactions).toBe(2);
    expect(summary.average_order_value).toBe(42000);
    expect(summary.by_payment_method.cash).toEqual({ count: 1, total: 34000 });
    expect(summary.by_payment_method.mobile_money).toEqual({ count: 1, total: 50000 });
    expect(summary.cancelled_transactions).toBe(1);
    expect(summary.cancelled_value).toBe(24000);
    expect(summary.pending_proforma_transactions).toBe(1);
    expect(summary.pending_proforma_value).toBe(120000);
  });

  it("computes exact Gross Profit, Net Profit, COGS, and flags missing zero-cost products", () => {
    const salesSummary = computeSalesSummary(syntheticSales);
    const expenseSummary = computeExpenseSummary(syntheticExpenses);
    const profit = computeProfitSummary(
      salesSummary,
      completedSaleItems,
      productMap,
      expenseSummary,
    );

    // Ground truth:
    // Revenue = 84,000
    // Known COGS = (10 * 2800) + (2 * 19500) = 28,000 + 39,000 = 67,000
    // Gross Profit = 84,000 - 67,000 = 17,000
    // Operating Expenses = 5,000 + 3,000 = 8,000
    // Net Profit = 17,000 - 8,000 = 9,000
    // Cashflow Surplus (Revenue - Expenses) = 84,000 - 8,000 = 76,000
    expect(profit.qualifying_revenue).toBe(84000);
    expect(profit.estimated_cogs).toBe(67000);
    expect(profit.gross_profit).toBe(17000);
    expect(profit.operating_expenses).toBe(8000);
    expect(profit.net_profit).toBe(9000);
    expect(profit.revenue_minus_expenses_cashflow).toBe(76000);
    expect(profit.products_missing_cost_count).toBe(1);
    expect(profit.revenue_from_missing_cost_products).toBe(2000);
    expect(profit.accounting_notes_and_limitations[0]).toContain("Gift Packaging Bag");
  });

  it("compares two sales periods accurately and groups period series in EAT timezone", () => {
    const todaySummary = computeSalesSummary(syntheticSales);
    const yesterdaySummary = computeSalesSummary([
      {
        id: "y-1",
        subtotal: 40000,
        discount: 0,
        tax: 0,
        total: 40000,
        payment_method: "cash",
        status: "completed",
        created_at: "2026-12-13T11:00:00+03:00",
      },
    ]);

    const cmp = computeSalesComparison(todaySummary, yesterdaySummary);
    expect(cmp.revenue_difference).toBe(44000);
    expect(cmp.revenue_percent_change).toBe(110);
    expect(cmp.direction).toBe("up");

    const trend = computeSalesByPeriod(
      [
        ...syntheticSales,
        {
          id: "y-1",
          subtotal: 40000,
          discount: 0,
          tax: 0,
          total: 40000,
          payment_method: "cash",
          status: "completed",
          created_at: "2026-12-13T23:30:00+03:00", // 20:30 UTC, still Dec 13 in EAT!
        },
      ],
      "day",
    );
    expect(trend.periods_count).toBe(2);
    expect(trend.best_performing_period?.period).toBe("2026-12-14");
    expect(trend.best_performing_period?.revenue).toBe(84000);
  });

  it("ranks top products and redacts cost/profit fields for non-manager roles", () => {
    const managerView = computeTopProducts(completedSaleItems, productMap, branchStockMap, {
      sortBy: "gross_profit",
      includeFinancials: true,
    });
    expect(managerView.products[0].product_name).toBe("Korie Cooking Oil 5L");
    expect("estimated_gross_profit" in managerView.products[0]).toBe(true);

    const cashierView = computeTopProducts(completedSaleItems, productMap, branchStockMap, {
      sortBy: "gross_profit", // Should fall back to revenue and strip profit fields
      includeFinancials: false,
    });
    expect(cashierView.sorted_by).toBe("revenue");
    expect("estimated_gross_profit" in cashierView.products[0]).toBe(false);
    expect("estimated_cogs" in cashierView.products[0]).toBe(false);
  });

  it("identifies out-of-stock, low-stock, slow-moving dead stock, and debt balances accurately", () => {
    const sold30Map = new Map<string, number>([
      ["prod-sugar", 60], // 2/day
      ["prod-oil", 30], // 1/day
      ["prod-custom", 5],
    ]);

    const lowStock = computeLowStockReport(
      syntheticProducts,
      branchStockMap,
      sold30Map,
      [
        {
          product_id: "prod-sugar",
          batch_number: "B-12",
          expiry_date: "2026-12-20",
          stock_quantity: 4,
        },
      ],
      "2026-12-14",
    );

    expect(lowStock.out_of_stock_total_count).toBe(1);
    expect(lowStock.out_of_stock_items[0].name).toBe("Korie Cooking Oil 5L");
    expect(lowStock.low_stock_total_count).toBe(1);
    expect(lowStock.low_stock_items[0].name).toBe("Kilombero Sugar 1kg");
    expect(lowStock.expiring_or_expired_batches).toHaveLength(1);

    const inv = computeInventorySummary(syntheticProducts, branchStockMap, sold30Map, {
      slowMovingDays: 30,
      includeFinancials: true,
    });
    expect(inv.slow_moving_total_count).toBe(1);
    expect(inv.slow_moving_products[0].name).toBe("Vintage Wall Clock");
    expect(inv.slow_moving_products[0].retail_value).toBe(270000);

    const customers: RawCustomerRecord[] = [
      { id: "c1", name: "Mama Ntilie", phone: "0712000111", balance: 45000 },
      { id: "c2", name: "Zero Debt Customer", phone: "0712000222", balance: 0 },
    ];
    const invoices: RawInvoiceRecord[] = [
      {
        id: "inv1",
        invoice_number: "INV-001",
        total_amount: 100000,
        amount_paid: 55000,
        balance: 45000,
        payment_status: "unpaid",
        created_at: "2026-12-10T10:00:00Z",
      },
    ];
    const suppliers: RawSupplierRecord[] = [
      { id: "s1", name: "Azam Distributors", balance: 180000 },
    ];

    const debts = computeDebtSummary(customers, invoices, suppliers);
    expect(debts.total_customer_debt_receivable).toBe(45000);
    expect(debts.customers_with_debt_count).toBe(1);
    expect(debts.unpaid_invoices_balance).toBe(45000);
    expect(debts.total_supplier_payables).toBe(180000);
  });
});

describe("MAUZO AI — Security, RBAC, Quotas & Production Safety Guards", () => {
  it("blocks unapproved tools, write attempts, and enforces cashier RBAC restrictions", () => {
    expect(assertToolPermission("execute_raw_sql", ["admin"]).allowed).toBe(false);
    expect(assertToolPermission("delete_sale", ["owner"]).allowed).toBe(false);

    // Cashiers cannot call financial tools
    expect(canAccessFinancialIntelligence(["cashier"])).toBe(false);
    expect(assertToolPermission("get_profit_summary", ["cashier"]).allowed).toBe(false);
    expect(assertToolPermission("get_expense_summary", ["cashier"]).allowed).toBe(false);
    expect(assertToolPermission("get_debt_summary", ["cashier"]).allowed).toBe(false);
    // Cashiers CAN call operational tools
    expect(assertToolPermission("get_low_stock_products", ["cashier"]).allowed).toBe(true);
    expect(assertToolPermission("get_sales_summary", ["cashier"]).allowed).toBe(true);

    // Managers, Admins, Owners, and Super Admins can call financial tools
    expect(assertToolPermission("get_profit_summary", ["manager"]).allowed).toBe(true);
    expect(assertToolPermission("get_profit_summary", ["admin"]).allowed).toBe(true);
    expect(assertToolPermission("get_profit_summary", ["owner"]).allowed).toBe(true);
    expect(assertToolPermission("get_profit_summary", ["super_admin"]).allowed).toBe(true);
  });

  it("rejects SQL injection payloads, non-existent dates, reversed ranges, and >366-day spans", () => {
    expect(
      validateAndBuildDateRange("2026-12-01; DROP TABLE sales;--", "2026-12-14").ok,
    ).toBe(false);
    expect(validateAndBuildDateRange("2026-02-31", "2026-03-01").ok).toBe(false);
    expect(validateAndBuildDateRange("2026-12-14", "2026-12-01").ok).toBe(false);
    expect(validateAndBuildDateRange("2024-01-01", "2026-12-14").ok).toBe(false);

    const valid = validateAndBuildDateRange("2026-12-01", "2026-12-14");
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.startIsoUtcOffset).toBe("2026-12-01T00:00:00.000+03:00");
      expect(valid.endIsoUtcOffset).toBe("2026-12-14T23:59:59.999+03:00");
      expect(valid.daySpan).toBe(14);
    }
  });

  it("enforces prompt size limits, language detection, rate limits, and daily/monthly quotas", () => {
    expect(validateUserPrompt("").valid).toBe(false);
    expect(validateUserPrompt("x".repeat(2001)).valid).toBe(false);
    expect(validateUserPrompt("Leo biashara imeendaje?").valid).toBe(true);

    expect(detectLanguage("Nimeuza kiasi gani leo?")).toBe("sw");
    expect(detectLanguage("Na jana je?")).toBe("sw");
    expect(detectLanguage("How much have I sold today?")).toBe("en");

    const defaults = resolvePackageQuotaDefaults("kilimanjaro");
    const limits = {
      isEnabled: true,
      packageTier: "kilimanjaro",
      ...defaults,
    };

    // Burst rate limit
    const rateBlocked = evaluateQuotaLimits(
      limits,
      { lastMinuteCount: 10, todayCount: 10, monthCount: 10 },
      "sw",
    );
    expect(rateBlocked.allowed).toBe(false);
    if (!rateBlocked.allowed) expect(rateBlocked.code).toBe("RATE_LIMIT_PER_MINUTE");

    // Daily quota exceeded
    const dailyBlocked = evaluateQuotaLimits(
      limits,
      { lastMinuteCount: 0, todayCount: 50, monthCount: 50 },
      "en",
    );
    expect(dailyBlocked.allowed).toBe(false);
    if (!dailyBlocked.allowed) expect(dailyBlocked.code).toBe("DAILY_QUOTA_EXCEEDED");

    // Monthly quota exceeded
    const monthlyBlocked = evaluateQuotaLimits(
      limits,
      { lastMinuteCount: 0, todayCount: 5, monthCount: 750 },
      "sw",
    );
    expect(monthlyBlocked.allowed).toBe(false);
    if (!monthlyBlocked.allowed) expect(monthlyBlocked.code).toBe("MONTHLY_QUOTA_EXCEEDED");

    // Allowed
    const allowed = evaluateQuotaLimits(
      limits,
      { lastMinuteCount: 1, todayCount: 10, monthCount: 100 },
      "sw",
    );
    expect(allowed.allowed).toBe(true);
    if (allowed.allowed) {
      expect(allowed.dailyRemaining).toBe(39);
      expect(allowed.monthlyRemaining).toBe(649);
    }

    expect(estimateGeminiCostUsd(100_000, 20_000)).toBeCloseTo(0.08, 4);

    // Fast-path 1-turn pre-fetch intent routing & RBAC guard
    const refs = getReferenceDates(new Date("2026-12-14T12:00:00+03:00"));
    expect(detectFastPathToolIntent("How much have I sold today?", refs, true)?.toolName).toBe(
      "get_sales_summary",
    );
    expect(detectFastPathToolIntent("Nimeuza kiasi gani leo?", refs, true)?.toolName).toBe(
      "get_sales_summary",
    );
    expect(detectFastPathToolIntent("Which products need restocking?", refs, true)?.toolName).toBe(
      "get_low_stock_products",
    );
    expect(detectFastPathToolIntent("Which products are selling best?", refs, true)?.toolName).toBe(
      "get_top_products",
    );
    expect(detectFastPathToolIntent("Give me this week's business report.", refs, true)?.toolName).toBe(
      "get_business_performance",
    );
    expect(detectFastPathToolIntent("Nipe muhtasari wa biashara yangu.", refs, true)?.toolName).toBe(
      "get_business_performance",
    );
    expect(detectFastPathToolIntent("Nimepata faida kiasi gani leo?", refs, true)?.toolName).toBe(
      "get_profit_summary",
    );
    expect(detectFastPathToolIntent("Faida yangu ya mwezi huu ni kiasi gani?", refs, true)?.toolName).toBe(
      "get_profit_summary",
    );
    expect(detectFastPathToolIntent("Wateja gani wanadaiwa na kiasi gani?", refs, true)?.toolName).toBe(
      "get_debt_summary",
    );
    expect(detectFastPathToolIntent("Matumizi yangu ya mwezi huu ni kiasi gani?", refs, true)?.toolName).toBe(
      "get_expense_summary",
    );
    expect(detectFastPathToolIntent("Compare today's sales with yesterday.", refs, true)?.toolName).toBe(
      "compare_sales_periods",
    );
    expect(detectFastPathToolIntent("Which products have not sold recently?", refs, true)?.toolName).toBe(
      "get_inventory_summary",
    );
    expect(detectFastPathToolIntent("Ni bidhaa zipi haziuziki hivi karibuni?", refs, true)?.toolName).toBe(
      "get_inventory_summary",
    );
    // Cashier cannot pre-fetch profit or debt summaries
    expect(detectFastPathToolIntent("Nimepata faida kiasi gani leo?", refs, false)).toBeNull();
    expect(detectFastPathToolIntent("Wateja gani wanadaiwa na kiasi gani?", refs, false)).toBeNull();
  });

  it("verifies zero API key leakage in frontend code, non-deprecated Gemini model, and additive-only SQL migration", () => {
    const repoRoot = process.cwd();

    // 1. Scan src/ to guarantee GEMINI_API_KEY or VITE_GEMINI* is never present in client code
    const scanDir = (dir: string): string[] => {
      const files: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...scanDir(full));
        else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(full);
      }
      return files;
    };

    for (const file of scanDir(path.join(repoRoot, "src"))) {
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toMatch(/GEMINI_API_KEY/);
      expect(content).not.toMatch(/VITE_GEMINI/i);
      expect(content).not.toMatch(/AIza[0-9A-Za-z_-]{30,}/);
    }

    // 2. Verify Edge Function uses @google/genai >= 2.3.0, current fast Flash-Lite model, and server-side business check
    const edgeSource = fs.readFileSync(
      path.join(repoRoot, "supabase/functions/mauzo-ai/index.ts"),
      "utf8",
    );
    expect(edgeSource).toContain("npm:@google/genai@^2.3.0");
    expect(edgeSource).toContain("gemini-3.5-flash-lite");
    expect(edgeSource).not.toContain("@google/generative-ai");
    expect(edgeSource).not.toMatch(/gemini-(?:1\.5|2\.0|2\.5)/);
    expect(edgeSource).toContain('userClient.rpc("current_business_id")');
    expect(edgeSource).toContain("CROSS_TENANT_DENIED");

    // 3. Verify SQL migration is strictly additive and enables RLS on all 4 new AI tables
    const migrationSql = fs.readFileSync(
      path.join(repoRoot, "supabase/migrations/20261214000000_mauzo_ai_assistant.sql"),
      "utf8",
    );
    expect(migrationSql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(migrationSql).not.toMatch(/\bTRUNCATE\b/i);
    expect(migrationSql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(migrationSql).toContain("ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;");
    expect(migrationSql).toContain("ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;");
    expect(migrationSql).toContain("ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;");
    expect(migrationSql).toContain("ALTER TABLE public.ai_business_quotas ENABLE ROW LEVEL SECURITY;");
  });
});

describe("MAUZO AI — Conversational UI, Bilingual Flows & Sidebar Integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockReset();
    mockGetSession.mockReset();
    mockFrom.mockReset();
    mockRpc.mockReset();
    setLang("en");
    mockPathname = "/mauzo-ai";
    mockAuthState = {
      user: { id: "owner-1", email: "owner@shop.co.tz", user_metadata: {} },
      roles: ["admin"],
      business: {
        id: "biz-1",
        business_name: "Kariakoo Super",
        account_status: "approved",
        expiry_date: "2027-12-31T23:59:59Z",
      },
      branchId: "branch-1",
      availableBranches: [{ id: "branch-1", name: "Main Branch" }],
      isSuperAdmin: false,
      isAdmin: true,
      isManager: true,
      isSupportMode: false,
      supportSession: null,
      loading: false,
      switchBranch: vi.fn(),
    };

    mockGetSession.mockResolvedValue({
      data: { session: { access_token: "jwt-token-123" } },
    });

    mockRpc.mockResolvedValue({
      data: {
        is_enabled: true,
        package: "kilimanjaro",
        daily_limit: 50,
        daily_used: 3,
        daily_remaining: 47,
        monthly_limit: 750,
        monthly_used: 12,
        monthly_remaining: 738,
      },
      error: null,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "ai_conversations") {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue({
            data: [
              {
                id: "conv-existing",
                business_id: "biz-1",
                branch_id: "branch-1",
                user_id: "owner-1",
                title: "Ripoti ya Mauzo ya Wiki",
                language: "sw",
                last_message_at: "2026-12-14T10:00:00Z",
                created_at: "2026-12-14T10:00:00Z",
              },
            ],
            error: null,
          }),
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({ error: null }),
            }),
          }),
        };
      }
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue({ data: [], error: null }),
      };
    });
  });

  it("renders welcome screen with required identity, tagline, and all 6 bilingual suggested prompts", async () => {
    renderWithQuery(<MauzoAiRouteContainer />);

    expect(screen.getByText("Habari! Karibu Mauzo AI.")).toBeInTheDocument();
    expect(
      screen.getByText("Your intelligent business assistant. Ask me anything about your business."),
    ).toBeInTheDocument();
    expect(MAUZO_AI_SUGGESTED_QUESTIONS).toHaveLength(12);

    for (const q of MAUZO_AI_SUGGESTED_QUESTIONS) {
      expect(screen.getByText(q.prompt)).toBeInTheDocument();
    }
  });

  it("sends Swahili question, renders verified insight cards, and preserves conversationId on follow-up ('Na jana je?')", async () => {
    mockInvoke
      .mockResolvedValueOnce({
        data: {
          ok: true,
          conversationId: "conv-sw-1",
          message: {
            id: "msg-1",
            role: "assistant",
            content: "Leo umeuza jumla ya **TZS 240,000** kupitia miamala 8 iliyokamilika.",
            structured_data: {
              cards: [
                {
                  label: "Mauzo Halisi (Completed)",
                  value: "TZS 240,000",
                  sublabel: "8 miamala",
                  tone: "positive",
                },
              ],
            },
            tools_used: ["get_sales_summary"],
            created_at: "2026-12-14T12:00:00Z",
          },
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          ok: true,
          conversationId: "conv-sw-1",
          message: {
            id: "msg-2",
            role: "assistant",
            content: "Jana mauzo yako yalikuwa **TZS 180,000**, hivyo leo mauzo yamepanda kwa **+33.3%**.",
            tools_used: ["compare_sales_periods"],
            created_at: "2026-12-14T12:01:00Z",
          },
        },
        error: null,
      });

    renderWithQuery(<MauzoAiRouteContainer />);

    // Click suggested Swahili prompt
    fireEvent.click(screen.getByText("Nimeuza kiasi gani leo?"));

    await waitFor(() => {
      expect(screen.getAllByText("TZS 240,000").length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.queryByText(/Verified DB:/i)).not.toBeInTheDocument();

    expect(mockInvoke).toHaveBeenNthCalledWith(1, "mauzo-ai", {
      body: {
        message: "Nimeuza kiasi gani leo?",
        conversationId: null,
        branchId: "branch-1",
      },
    });

    // Free-text composer is intentionally removed; users click preset quick-question options
    expect(screen.queryByPlaceholderText(/Uliza kuhusu mauzo/i)).not.toBeInTheDocument();

    // Click another preset question from the quick-questions bar and confirm conversationId is preserved
    fireEvent.click(screen.getByText("Which products need restocking?"));

    await waitFor(() => {
      expect(screen.getByText(/yamepanda kwa/i)).toBeInTheDocument();
    });

    expect(mockInvoke).toHaveBeenNthCalledWith(2, "mauzo-ai", {
      body: {
        message: "Which products need restocking?",
        conversationId: "conv-sw-1",
        branchId: "branch-1",
      },
    });
  });

  it("handles API failure gracefully without crashing and retries cleanly when Retry is clicked", async () => {
    mockInvoke
      .mockResolvedValueOnce({
        data: {
          ok: false,
          code: "AI_TIMEOUT",
          error: "The request took longer than expected. Please click 'Retry'.",
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          ok: true,
          conversationId: "conv-retry-1",
          message: {
            id: "msg-recovered",
            role: "assistant",
            content: "Today's completed sales are **TZS 510,000**.",
            tools_used: ["get_sales_summary"],
            created_at: "2026-12-14T12:05:00Z",
          },
        },
        error: null,
      });

    renderWithQuery(<MauzoAiRouteContainer />);
    fireEvent.click(screen.getByText("How much have I sold today?"));

    const retryBtn = await screen.findByRole("button", { name: /Retry/i });
    expect(retryBtn).toBeInTheDocument();

    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText(/510,000/)).toBeInTheDocument();
    });

    // Retry must NOT duplicate the user's prompt bubble (1 <p> bubble + 1 quick-question <button>) and must send isRetry: true
    expect(screen.getAllByText("How much have I sold today?")).toHaveLength(2);
    expect(mockInvoke).toHaveBeenNthCalledWith(2, "mauzo-ai", {
      body: {
        message: "How much have I sold today?",
        conversationId: null,
        branchId: "branch-1",
        isRetry: true,
      },
    });
  });

  it("integrates MAUZO AI into AppShell merchant sidebar without breaking existing POS navigation", () => {
    mockPathname = "/dashboard";
    renderWithQuery(
      <AppShell>
        <div>Dashboard Body</div>
      </AppShell>,
    );

    expect(screen.getAllByText("MAUZO AI").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Point of Sale|Mauzo/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Products").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Reports").length).toBeGreaterThan(0);
  });
});
