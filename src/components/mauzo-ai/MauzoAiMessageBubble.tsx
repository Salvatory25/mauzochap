import { useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Database,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  User,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import type { MauzoAiMessage } from "@/lib/mauzo-ai";
import { toast } from "sonner";

interface MauzoAiMessageBubbleProps {
  message: MauzoAiMessage;
  onRetry?: (prompt: string) => void;
  isBusy?: boolean;
}

const TOOL_LABELS: Record<string, string> = {
  get_sales_summary: "Sales Summary",
  get_sales_by_period: "Sales Trend",
  compare_sales_periods: "Period Comparison",
  get_top_products: "Top Products",
  get_low_stock_products: "Stock Alerts",
  get_inventory_summary: "Inventory Health",
  get_expense_summary: "Expenses",
  get_profit_summary: "Profitability",
  get_debt_summary: "Debts & Payables",
  get_business_performance: "Business Scorecard",
};

function renderFormattedLine(line: string, idx: number) {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <span key={idx}>
      {parts.map((part, i) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <strong key={i} className="font-semibold text-foreground">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return (
            <code
              key={i}
              className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </span>
  );
}

function FormattedAssistantText({ content }: { content: string }) {
  const lines = content.split("\n");
  const elements: React.ReactNode[] = [];
  let bulletBuffer: string[] = [];

  const flushBullets = (keyBase: string) => {
    if (bulletBuffer.length === 0) return;
    elements.push(
      <ul key={keyBase} className="list-disc pl-5 space-y-1 my-2 text-sm leading-relaxed">
        {bulletBuffer.map((item, idx) => (
          <li key={idx}>{renderFormattedLine(item, idx)}</li>
        ))}
      </ul>,
    );
    bulletBuffer = [];
  };

  lines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushBullets(`ul-${index}`);
      return;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      bulletBuffer.push(trimmed.replace(/^[-*•]\s+/, ""));
      return;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      flushBullets(`ul-${index}`);
      elements.push(
        <p key={`ol-${index}`} className="text-sm leading-relaxed my-1.5 pl-1">
          {renderFormattedLine(trimmed, index)}
        </p>,
      );
      return;
    }

    flushBullets(`ul-${index}`);

    if (trimmed.startsWith("### ")) {
      elements.push(
        <h4
          key={`h4-${index}`}
          className="text-sm font-bold text-foreground mt-3 mb-1 tracking-tight"
        >
          {renderFormattedLine(trimmed.slice(4), index)}
        </h4>,
      );
      return;
    }

    if (trimmed.startsWith("## ") || trimmed.startsWith("# ")) {
      const headingText = trimmed.replace(/^#+\s+/, "");
      elements.push(
        <h3
          key={`h3-${index}`}
          className="text-base font-bold text-foreground mt-3 mb-1 tracking-tight"
        >
          {renderFormattedLine(headingText, index)}
        </h3>,
      );
      return;
    }

    elements.push(
      <p key={`p-${index}`} className="text-sm leading-relaxed my-1.5">
        {renderFormattedLine(trimmed, index)}
      </p>,
    );
  });

  flushBullets("ul-final");
  return <div className="text-foreground/90">{elements}</div>;
}

export function MauzoAiMessageBubble({
  message,
  onRetry,
  isBusy,
}: MauzoAiMessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "user";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      toast.success("Copied response to clipboard");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy text");
    }
  };

  if (isUser) {
    return (
      <div className="flex justify-end gap-2.5">
        <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-sm bg-primary text-primary-foreground px-4 py-2.5 shadow-2xs">
          <p className="text-sm whitespace-pre-wrap leading-relaxed">{message.content}</p>
        </div>
        <div className="h-8 w-8 rounded-full bg-muted border border-border flex items-center justify-center shrink-0 mt-0.5">
          <User className="h-4 w-4 text-muted-foreground" />
        </div>
      </div>
    );
  }

  const structured = message.structured_data;
  const tools = message.tools_used ?? [];

  return (
    <div className="flex items-start gap-2.5 sm:gap-3">
      <div
        className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
          message.isError
            ? "bg-destructive/10 text-destructive border border-destructive/30"
            : "bg-primary text-primary-foreground"
        }`}
      >
        {message.isError ? <AlertTriangle className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
      </div>

      <div className="flex-1 min-w-0 space-y-3">
        <div
          className={`rounded-2xl rounded-tl-sm border p-4 shadow-2xs ${
            message.isError
              ? "border-destructive/40 bg-destructive/5"
              : "border-border bg-card"
          }`}
        >
          {/* Verified Metric Cards */}
          {structured?.cards && structured.cards.length > 0 && (
            <div className="mb-4">
              {structured.periodLabel && (
                <p className="text-[11px] font-medium text-muted-foreground mb-2">
                  {structured.periodLabel}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {structured.cards.map((card, idx) => {
                  const toneBorder =
                    card.tone === "positive"
                      ? "border-emerald-500/30 bg-emerald-500/5"
                      : card.tone === "warning"
                        ? "border-amber-500/30 bg-amber-500/5"
                        : card.tone === "danger"
                          ? "border-destructive/30 bg-destructive/5"
                          : "border-border bg-muted/30";
                  return (
                    <div
                      key={`${card.label}-${idx}`}
                      className={`rounded-xl border p-3 ${toneBorder}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                          {card.label}
                        </span>
                        {card.trend === "up" && (
                          <TrendingUp className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                        )}
                        {card.trend === "down" && (
                          <TrendingDown className="h-3.5 w-3.5 text-destructive shrink-0" />
                        )}
                      </div>
                      <p className="text-base sm:text-lg font-bold text-foreground mt-1 truncate">
                        {card.value}
                      </p>
                      {card.sublabel && (
                        <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                          {card.sublabel}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Main Natural-Language Explanation */}
          <FormattedAssistantText content={message.content} />

          {/* Verified Mini Trend Chart */}
          {structured?.chart && structured.chart.points.length > 1 && (
            <div className="mt-4 rounded-xl border border-border bg-muted/20 p-3">
              <p className="text-xs font-semibold text-foreground mb-2">
                {structured.chart.title}
              </p>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={structured.chart.points}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      width={60}
                      tickFormatter={(v: number) =>
                        v >= 1_000_000
                          ? `${(v / 1_000_000).toFixed(1)}M`
                          : v >= 1_000
                            ? `${Math.round(v / 1_000)}k`
                            : String(v)
                      }
                    />
                    <Tooltip
                      formatter={(val: number) => [
                        `TZS ${Math.round(Number(val) || 0).toLocaleString("en-US")}`,
                        structured.chart?.valueLabel || "Amount",
                      ]}
                    />
                    <Bar dataKey="value" fill="currentColor" className="text-primary" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Verified Data Tables */}
          {structured?.tables &&
            structured.tables.map((tbl, tIdx) => (
              <div
                key={`${tbl.title}-${tIdx}`}
                className="mt-4 rounded-xl border border-border overflow-hidden"
              >
                <div className="bg-muted/50 px-3 py-2 border-b border-border">
                  <p className="text-xs font-semibold text-foreground">{tbl.title}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/20">
                        {tbl.columns.map((col, cIdx) => (
                          <th
                            key={cIdx}
                            className={`px-3 py-2 font-semibold text-muted-foreground ${
                              cIdx === 0 ? "text-left" : "text-right"
                            }`}
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {tbl.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-muted/20">
                          {row.map((cell, cellIdx) => (
                            <td
                              key={cellIdx}
                              className={`px-3 py-2 ${
                                cellIdx === 0
                                  ? "text-left font-medium text-foreground"
                                  : "text-right font-mono text-foreground/90"
                              }`}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}

          {/* Accounting Notes & Data Limitations */}
          {structured?.limitations && structured.limitations.length > 0 && (
            <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>Accounting Note / Angalizo la Mahesabu</span>
              </p>
              {structured.limitations.map((lim, lIdx) => (
                <p key={lIdx} className="leading-relaxed opacity-90">
                  {lim}
                </p>
              ))}
            </div>
          )}

          {/* Action Bar: Verified Tools Provenance, Copy, Retry */}
          <div className="mt-3 pt-2.5 border-t border-border/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {tools.length > 0 && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded-md">
                  <Database className="h-3 w-3 text-emerald-600" />
                  <span>
                    Verified DB:{" "}
                    {tools.map((t) => TOOL_LABELS[t] || t).join(", ")}
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 ml-auto">
              {message.isError && message.retryPrompt && onRetry && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => onRetry(message.retryPrompt!)}
                  className="h-7 px-2.5 text-xs gap-1.5"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry
                </Button>
              )}
              {!message.isError && (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  aria-label="Copy response"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
