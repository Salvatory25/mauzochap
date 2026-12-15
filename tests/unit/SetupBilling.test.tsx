import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SetupBilling } from "@/routes/_authenticated/setup-billing";

const mockNavigate = vi.fn();
let mockBusiness: any = null;

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: any) => opts,
  Link: ({ children, to, className }: any) => (
    <a href={typeof to === "string" ? to : "#"} className={className}>
      {children}
    </a>
  ),
  useNavigate: () => mockNavigate,
}));

vi.mock("@/lib/use-auth", () => ({
  useAuth: () => ({ business: mockBusiness }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [], error: null }),
    }),
  },
}));

describe("SetupBilling — Boresha / Lipia Kifurushi Direct Billing Access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBusiness = {
      id: "biz-active-1",
      business_name: "Mwanza Fresh Mart",
      account_status: "approved",
      package: "trial",
      expiry_date: "2027-01-15T23:59:59Z",
    };
  });

  it("allows an active approved business clicking Boresha / Lipia Kifurushi to stay on /setup-billing and view payment methods", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <SetupBilling />
      </QueryClientProvider>,
    );

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.getByText(/Vifurushi vya MauzoChap \/ Subscription Plans/i)).toBeInTheDocument();
    expect(screen.getByText(/Payment Details/i)).toBeInTheDocument();
    expect(screen.getByText(/CRDB Bank:/i)).toBeInTheDocument();
    expect(screen.getByText("0152000A01Y00")).toBeInTheDocument();
    expect(screen.queryByText(/Mix By Yass/i)).not.toBeInTheDocument();
    expect(screen.queryByText("0674673494")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Submit Payment for Verification/i })).toBeInTheDocument();
    expect(screen.getByText(/Rudi Dashboard \/ Back to Dashboard/i)).toBeInTheDocument();
  });
});
