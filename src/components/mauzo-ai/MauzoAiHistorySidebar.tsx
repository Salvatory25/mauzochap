import { MessageSquare, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/i18n";
import type { MauzoAiConversation } from "@/lib/mauzo-ai";

interface MauzoAiHistorySidebarProps {
  conversations: MauzoAiConversation[];
  activeConversationId: string | null;
  onSelectConversation: (conversationId: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (conversationId: string) => void;
  isLoading?: boolean;
}

export function MauzoAiHistorySidebar({
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  isLoading,
}: MauzoAiHistorySidebarProps) {
  return (
    <div className="flex flex-col h-full bg-card">
      <div className="p-3 border-b border-border shrink-0">
        <Button
          type="button"
          onClick={onNewConversation}
          className="w-full justify-start gap-2 font-semibold"
          size="sm"
        >
          <Plus className="h-4 w-4" />
          <span>New Conversation / Mazungumzo Mapya</span>
        </Button>
      </div>

      <div className="px-3 pt-3 pb-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Conversation History ({conversations.length})
        </p>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
        {isLoading ? (
          <div className="px-3 py-6 text-xs text-muted-foreground text-center">
            Loading history...
          </div>
        ) : conversations.length === 0 ? (
          <div className="px-3 py-8 text-xs text-muted-foreground text-center space-y-1">
            <p className="font-medium text-foreground/80">No saved conversations yet</p>
            <p>Ask MAUZO AI a question to start your first business analysis thread.</p>
          </div>
        ) : (
          conversations.map((conv) => {
            const isActive = conv.id === activeConversationId;
            return (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                  isActive
                    ? "bg-primary/10 text-foreground border border-primary/20"
                    : "hover:bg-muted/60 text-foreground/80 border border-transparent"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className="flex items-start gap-2.5 min-w-0 flex-1 text-left"
                >
                  <MessageSquare
                    className={`h-4 w-4 shrink-0 mt-0.5 ${
                      isActive ? "text-primary" : "text-muted-foreground"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium truncate leading-snug">{conv.title}</p>
                    <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
                      {formatDate(conv.last_message_at)}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteConversation(conv.id);
                  }}
                  aria-label={`Delete conversation ${conv.title}`}
                  className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
