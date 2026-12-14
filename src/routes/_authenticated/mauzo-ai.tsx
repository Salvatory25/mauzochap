import { createFileRoute } from "@tanstack/react-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Bot,
  History,
  Loader2,
  Plus,
  Send,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/use-auth";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  deleteMauzoAiConversation,
  fetchMauzoAiQuotaStatus,
  listMauzoAiConversations,
  loadMauzoAiMessages,
  sendMauzoAiMessage,
  type MauzoAiMessage,
} from "@/lib/mauzo-ai";
import { MauzoAiWelcome } from "@/components/mauzo-ai/MauzoAiWelcome";
import { MauzoAiMessageBubble } from "@/components/mauzo-ai/MauzoAiMessageBubble";
import { MauzoAiHistorySidebar } from "@/components/mauzo-ai/MauzoAiHistorySidebar";

export const Route = createFileRoute("/_authenticated/mauzo-ai")({
  component: MauzoAiRouteContainer,
});

/**
 * Isolated ErrorBoundary so any unexpected render issue inside MAUZO AI
 * never affects POS checkout, sidebar navigation, or any other MauzoChap screen.
 */
class MauzoAiErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-border bg-card p-8 text-center space-y-4 max-w-lg mx-auto my-10">
          <div className="h-11 w-11 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
            <AlertCircle className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold">MAUZO AI encountered a display issue</h2>
            <p className="text-sm text-muted-foreground">
              Your POS, sales, and inventory modules remain completely unaffected.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => this.setState({ hasError: false })}
          >
            Reload MAUZO AI
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function MauzoAiRouteContainer() {
  return (
    <MauzoAiErrorBoundary>
      <MauzoAiPage />
    </MauzoAiErrorBoundary>
  );
}

export function MauzoAiPage() {
  const { business, branchId, availableBranches, isManager } = useAuth();
  const qc = useQueryClient();

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MauzoAiMessage[]>([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const sendingGuardRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const activeBranchName = useMemo(() => {
    if (!branchId) return null;
    return availableBranches?.find((b) => b.id === branchId)?.name ?? null;
  }, [availableBranches, branchId]);

  const { data: conversations = [], isLoading: isHistoryLoading } = useQuery({
    queryKey: ["mauzo-ai-conversations", business?.id],
    enabled: Boolean(business?.id),
    queryFn: () => listMauzoAiConversations(business?.id),
  });

  const { data: quotaStatus, refetch: refetchQuota } = useQuery({
    queryKey: ["mauzo-ai-quota", business?.id],
    enabled: Boolean(business?.id),
    queryFn: fetchMauzoAiQuotaStatus,
  });

  useEffect(() => {
    if (!isSending) {
      setElapsedSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isSending]);

  useEffect(() => {
    if (typeof messagesEndRef.current?.scrollIntoView === "function") {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, isSending]);

  // Reset thread if active business changes (e.g. Super Admin Support Mode switch)
  useEffect(() => {
    setActiveConversationId(null);
    setMessages([]);
  }, [business?.id]);

  const handleNewConversation = useCallback(() => {
    if (sendingGuardRef.current) return;
    setActiveConversationId(null);
    setMessages([]);
    setMobileHistoryOpen(false);
    textareaRef.current?.focus();
  }, []);

  const handleSelectConversation = useCallback(
    async (convId: string) => {
      if (sendingGuardRef.current || !business?.id) return;
      setMobileHistoryOpen(false);
      setActiveConversationId(convId);
      setIsLoadingThread(true);
      try {
        const loaded = await loadMauzoAiMessages(convId, business.id);
        setMessages(loaded);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not load conversation");
      } finally {
        setIsLoadingThread(false);
      }
    },
    [business?.id],
  );

  const confirmDeleteConversation = useCallback(async () => {
    if (!pendingDeleteId || !business?.id) return;
    const targetId = pendingDeleteId;
    setPendingDeleteId(null);
    try {
      await deleteMauzoAiConversation(targetId, business.id);
      if (activeConversationId === targetId) {
        setActiveConversationId(null);
        setMessages([]);
      }
      await qc.invalidateQueries({ queryKey: ["mauzo-ai-conversations", business.id] });
      toast.success("Conversation deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete conversation");
    }
  }, [activeConversationId, business?.id, pendingDeleteId, qc]);

  const submitPrompt = useCallback(
    async (rawPrompt: string, options?: { isRetry?: boolean }) => {
      const trimmed = rawPrompt.trim();
      if (!trimmed || sendingGuardRef.current) return;

      if (trimmed.length > 2000) {
        toast.error("Please keep your question under 2,000 characters.");
        return;
      }

      const isRetry = options?.isRetry === true;
      sendingGuardRef.current = true;
      setIsSending(true);
      if (!isRetry) {
        setInput("");
      }

      const optimisticUserMsg: MauzoAiMessage = {
        id: `local-user-${Date.now()}`,
        role: "user",
        content: trimmed,
        created_at: new Date().toISOString(),
      };

      setMessages((prev) => {
        const cleaned = prev.filter((m) => !(m.isError && m.retryPrompt === trimmed));
        const lastMsg = cleaned[cleaned.length - 1];
        if (isRetry && lastMsg?.role === "user" && lastMsg.content.trim() === trimmed) {
          return cleaned;
        }
        return [...cleaned, optimisticUserMsg];
      });

      try {
        const result = await sendMauzoAiMessage({
          message: trimmed,
          conversationId: activeConversationId,
          branchId,
          isRetry,
        });

        if (!result.ok || !result.message) {
          if (result.conversationId && !activeConversationId) {
            setActiveConversationId(result.conversationId);
          }
          const errAssistantMsg: MauzoAiMessage = {
            id: `local-err-${Date.now()}`,
            role: "assistant",
            content:
              result.error ||
              "Samahani, imeshindikana kupata jibu kwa sasa. Tafadhali jaribu tena.",
            created_at: new Date().toISOString(),
            isError: true,
            errorCode: result.code,
            retryPrompt: trimmed,
          };
          setMessages((prev) => [...prev, errAssistantMsg]);
          return;
        }

        if (result.conversationId) {
          setActiveConversationId(result.conversationId);
        }

        setMessages((prev) => [...prev, result.message!]);
        void qc.invalidateQueries({ queryKey: ["mauzo-ai-conversations", business?.id] });
        void refetchQuota();
      } catch (err) {
        const errAssistantMsg: MauzoAiMessage = {
          id: `local-err-${Date.now()}`,
          role: "assistant",
          content:
            err instanceof Error
              ? err.message
              : "Network error while contacting MAUZO AI. Please try again.",
          created_at: new Date().toISOString(),
          isError: true,
          retryPrompt: trimmed,
        };
        setMessages((prev) => [...prev, errAssistantMsg]);
      } finally {
        sendingGuardRef.current = false;
        setIsSending(false);
      }
    },
    [activeConversationId, branchId, business?.id, qc, refetchQuota],
  );

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitPrompt(input);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submitPrompt(input);
    }
  };

  if (!business) {
    return (
      <div className="rounded-xl border border-border bg-card p-10 text-center space-y-3 max-w-md mx-auto my-12">
        <ShieldAlert className="h-8 w-8 text-muted-foreground mx-auto" />
        <h2 className="text-lg font-bold">Select an Active Business</h2>
        <p className="text-sm text-muted-foreground">
          MAUZO AI analyzes verified data for an active MauzoChap business account.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100dvh-9.5rem)] lg:h-[calc(100dvh-4rem)] min-h-[520px] rounded-2xl border border-border bg-card shadow-xs overflow-hidden">
      {/* Top Identity & Controls Header */}
      <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border bg-card shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
            <Bot className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-foreground truncate">
                MAUZO AI
              </h1>
              <span className="hidden sm:inline-block rounded-md bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                Your Intelligent Business Assistant
              </span>
            </div>
            <p className="text-xs text-muted-foreground truncate">
              Understand Your Business. Make Smarter Decisions.
              {!isManager ? " • Operational Cashier View" : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {quotaStatus && typeof quotaStatus.daily_remaining === "number" && (
            <span
              title="Remaining daily MAUZO AI requests"
              className="hidden md:inline-flex items-center rounded-md border border-border bg-muted/40 px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
            >
              Today: {quotaStatus.daily_remaining}/{quotaStatus.daily_limit} left
            </span>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleNewConversation}
            disabled={isSending}
            className="gap-1.5 h-8 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New Chat</span>
          </Button>

          {/* Mobile History Drawer */}
          <Sheet open={mobileHistoryOpen} onOpenChange={setMobileHistoryOpen}>
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="xl:hidden gap-1.5 h-8 text-xs"
                aria-label="Open conversation history"
              >
                <History className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">History</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[300px] p-0 flex flex-col">
              <SheetHeader className="px-4 py-3 border-b border-border">
                <SheetTitle className="text-sm font-bold">MAUZO AI History</SheetTitle>
              </SheetHeader>
              <div className="flex-1 min-h-0">
                <MauzoAiHistorySidebar
                  conversations={conversations}
                  activeConversationId={activeConversationId}
                  onSelectConversation={handleSelectConversation}
                  onNewConversation={handleNewConversation}
                  onDeleteConversation={(id) => setPendingDeleteId(id)}
                  isLoading={isHistoryLoading}
                />
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </header>

      {/* Body: Desktop History Sidebar + Main Conversational Stream */}
      <div className="flex flex-1 min-h-0">
        <aside className="hidden xl:block w-72 border-r border-border shrink-0">
          <MauzoAiHistorySidebar
            conversations={conversations}
            activeConversationId={activeConversationId}
            onSelectConversation={handleSelectConversation}
            onNewConversation={handleNewConversation}
            onDeleteConversation={(id) => setPendingDeleteId(id)}
            isLoading={isHistoryLoading}
          />
        </aside>

        <div className="flex-1 flex flex-col min-w-0 bg-muted/10">
          {/* Messages Scroll Viewport */}
          <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-5">
            {isLoadingThread ? (
              <div className="flex flex-col items-center justify-center py-20 gap-2 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                <p className="text-xs font-medium">Loading conversation...</p>
              </div>
            ) : messages.length === 0 ? (
              <MauzoAiWelcome
                businessName={business.business_name}
                branchName={activeBranchName}
                onSelectQuestion={(prompt) => void submitPrompt(prompt)}
                disabled={isSending}
              />
            ) : (
              <>
                {messages.map((msg) => (
                  <MauzoAiMessageBubble
                    key={msg.id}
                    message={msg}
                    onRetry={(retryText) => void submitPrompt(retryText, { isRetry: true })}
                    isBusy={isSending}
                  />
                ))}

                {isSending && (
                  <div className="flex items-start gap-3">
                    <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                      <Bot className="h-4 w-4" />
                    </div>
                    <div className="rounded-2xl rounded-tl-sm border border-border bg-card px-4 py-3 shadow-2xs flex items-center gap-2.5">
                      <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
                      <span className="text-xs sm:text-sm text-muted-foreground">
                        MAUZO AI inakagua taarifa halisi za duka lako... / Analyzing verified business data...
                        {elapsedSeconds > 0 ? ` (${elapsedSeconds}s)` : ""}
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Composer Bar */}
          <form
            onSubmit={handleFormSubmit}
            className="border-t border-border bg-card p-3 sm:px-5 sm:py-3.5 shrink-0"
          >
            <div className="flex items-end gap-2 max-w-4xl mx-auto">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                rows={1}
                maxLength={2000}
                disabled={isSending}
                placeholder="Uliza kuhusu mauzo, faida, stoo au madeni... / Ask about sales, profit, stock, or debts..."
                className="flex-1 resize-none rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-h-[42px] max-h-32 disabled:opacity-60"
              />
              <Button
                type="submit"
                disabled={isSending || !input.trim()}
                className="h-[42px] px-4 rounded-xl shrink-0 gap-1.5"
                aria-label="Send message to MAUZO AI"
              >
                {isSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span className="hidden sm:inline font-semibold">Send</span>
              </Button>
            </div>
            <p className="text-[10px] text-muted-foreground text-center mt-1.5">
              MAUZO AI reads live MauzoChap records in read-only mode. Verify critical accounting decisions against official reports.
            </p>
          </form>
        </div>
      </div>

      {/* Delete Conversation Confirmation Dialog */}
      <AlertDialog
        open={Boolean(pendingDeleteId)}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove this MAUZO AI conversation thread. Your actual business sales, inventory, and financial data are never affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void confirmDeleteConversation()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
