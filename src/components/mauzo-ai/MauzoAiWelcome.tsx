import { Bot, ArrowUpRight, ShieldCheck } from "lucide-react";
import { getSuggestedQuestionsForRole } from "@/lib/mauzo-ai";

interface MauzoAiWelcomeProps {
  businessName?: string | null;
  branchName?: string | null;
  isManager?: boolean;
  onSelectQuestion: (prompt: string) => void;
  disabled?: boolean;
}

export function MauzoAiWelcome({
  businessName,
  branchName,
  isManager = true,
  onSelectQuestion,
  disabled,
}: MauzoAiWelcomeProps) {
  const questions = getSuggestedQuestionsForRole(isManager);
  return (
    <div className="flex flex-col items-center justify-center py-6 sm:py-10 px-3 sm:px-6 max-w-3xl mx-auto w-full">
      <div className="w-12 h-12 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shadow-sm mb-4">
        <Bot className="h-6 w-6" />
      </div>

      <div className="text-center space-y-1.5 max-w-xl">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span>MAUZO AI</span>
          <span>•</span>
          <span>Understand Your Business. Make Smarter Decisions.</span>
        </div>

        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground pt-1">
          Habari! Karibu Mauzo AI.
        </h2>
        <p className="text-sm sm:text-base text-muted-foreground">
          Your intelligent business assistant. Ask me anything about your business.
        </p>

        {businessName && (
          <p className="text-xs text-muted-foreground pt-1 flex items-center justify-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>
              Connected to verified live data for{" "}
              <strong className="text-foreground">{businessName}</strong>
              {branchName ? ` (${branchName})` : ""}
            </span>
          </p>
        )}
      </div>

      <div className="w-full mt-7">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3 px-1">
          Suggested Questions / Maswali ya Kuanzia
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {questions.map((item) => (
            <button
              key={item.prompt}
              type="button"
              disabled={disabled}
              onClick={() => onSelectQuestion(item.prompt)}
              className="group flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-3.5 text-left hover:border-primary/50 hover:bg-muted/40 transition-colors disabled:opacity-50 disabled:pointer-events-none shadow-2xs"
            >
              <div className="space-y-1 min-w-0">
                <span className="inline-block rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {item.category} • {item.lang.toUpperCase()}
                </span>
                <p className="text-sm font-medium text-foreground leading-snug">
                  {item.prompt}
                </p>
              </div>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground group-hover:text-primary shrink-0 mt-0.5 transition-colors" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
