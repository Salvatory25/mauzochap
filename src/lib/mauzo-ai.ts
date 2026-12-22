import { supabase } from "@/integrations/supabase/client";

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

export interface MauzoAiConversation {
  id: string;
  business_id: string;
  branch_id: string | null;
  user_id: string;
  title: string;
  language: "sw" | "en";
  last_message_at: string;
  created_at: string;
}

export interface MauzoAiMessage {
  id: string;
  conversation_id?: string;
  role: "user" | "assistant";
  content: string;
  structured_data?: MauzoAiStructuredPayload | null;
  tools_used?: string[];
  model?: string | null;
  created_at: string;
  isError?: boolean;
  errorCode?: string;
  retryPrompt?: string;
}

export interface MauzoAiQuotaStatus {
  is_enabled: boolean;
  package?: string;
  daily_limit?: number;
  daily_used?: number;
  daily_remaining?: number;
  monthly_limit?: number;
  monthly_used?: number;
  monthly_remaining?: number;
}

export interface SendMauzoAiResponse {
  ok: boolean;
  conversationId?: string;
  message?: MauzoAiMessage;
  quota?: {
    daily_limit: number;
    daily_remaining: number;
    monthly_limit: number;
    monthly_remaining: number;
    package: string;
  };
  code?: string;
  error?: string;
}

export const MAUZO_AI_SUGGESTED_QUESTIONS: ReadonlyArray<{
  prompt: string;
  lang: "en" | "sw";
  category: string;
  requiresManager?: boolean;
}> = [
  {
    prompt: "How much have I sold today?",
    lang: "en",
    category: "Sales",
  },
  {
    prompt: "Which products are selling best?",
    lang: "en",
    category: "Top Products",
  },
  {
    prompt: "Which products need restocking?",
    lang: "en",
    category: "Inventory",
  },
  {
    prompt: "Give me this week's business report.",
    lang: "en",
    category: "Performance",
  },
  {
    prompt: "Nimeuza kiasi gani leo?",
    lang: "sw",
    category: "Mauzo",
  },
  {
    prompt: "Nipe muhtasari wa biashara yangu.",
    lang: "sw",
    category: "Muhtasari",
  },
  {
    prompt: "Faida yangu ya mwezi huu ni kiasi gani?",
    lang: "sw",
    category: "Faida",
    requiresManager: true,
  },
  {
    prompt: "Wateja gani wanadaiwa na kiasi gani?",
    lang: "sw",
    category: "Madeni",
    requiresManager: true,
  },
  {
    prompt: "Matumizi yangu ya mwezi huu ni kiasi gani?",
    lang: "sw",
    category: "Matumizi",
    requiresManager: true,
  },
  {
    prompt: "Compare today's sales with yesterday.",
    lang: "en",
    category: "Comparison",
  },
  {
    prompt: "Which products have not sold recently?",
    lang: "en",
    category: "Slow Stock",
  },
  {
    prompt: "Ni bidhaa zipi haziuziki hivi karibuni?",
    lang: "sw",
    category: "Stoo",
  },
];

export function getSuggestedQuestionsForRole(isManager: boolean) {
  return MAUZO_AI_SUGGESTED_QUESTIONS.filter(
    (q) => !q.requiresManager || isManager,
  );
}

// Untyped table accessor for additive AI tables prior to types regeneration
const dbAny = supabase as unknown as {
  from: (table: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: any; error: any }>;
  functions: typeof supabase.functions;
  auth: typeof supabase.auth;
};

export async function listMauzoAiConversations(
  businessId: string | null | undefined,
): Promise<MauzoAiConversation[]> {
  if (!businessId) return [];
  const { data, error } = await dbAny
    .from("ai_conversations")
    .select("id, business_id, branch_id, user_id, title, language, last_message_at, created_at")
    .eq("business_id", businessId)
    .eq("is_archived", false)
    .order("last_message_at", { ascending: false })
    .limit(40);

  if (error) {
    // Gracefully return empty list if additive migration is not applied yet
    return [];
  }
  return (data ?? []) as MauzoAiConversation[];
}

export async function loadMauzoAiMessages(
  conversationId: string,
  businessId: string | null | undefined,
): Promise<MauzoAiMessage[]> {
  if (!conversationId || !businessId) return [];
  const { data, error } = await dbAny
    .from("ai_messages")
    .select(
      "id, conversation_id, role, content, structured_data, tools_used, model, created_at",
    )
    .eq("conversation_id", conversationId)
    .eq("business_id", businessId)
    .order("created_at", { ascending: true })
    .limit(150);

  if (error) {
    throw new Error(error.message || "Failed to load conversation messages.");
  }
  return (data ?? []) as MauzoAiMessage[];
}

export async function deleteMauzoAiConversation(
  conversationId: string,
  businessId: string | null | undefined,
): Promise<void> {
  if (!conversationId || !businessId) return;
  const { error } = await dbAny
    .from("ai_conversations")
    .delete()
    .eq("id", conversationId)
    .eq("business_id", businessId);

  if (error) {
    throw new Error(error.message || "Failed to delete conversation.");
  }
}

export async function fetchMauzoAiQuotaStatus(): Promise<MauzoAiQuotaStatus | null> {
  try {
    const { data, error } = await dbAny.rpc("get_mauzo_ai_quota_status");
    if (error || !data) return null;
    return data as MauzoAiQuotaStatus;
  } catch {
    return null;
  }
}

export async function sendMauzoAiMessage(params: {
  message: string;
  conversationId?: string | null;
  branchId?: string | null;
  isRetry?: boolean;
}): Promise<SendMauzoAiResponse> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData?.session?.access_token) {
    return {
      ok: false,
      code: "SESSION_EXPIRED",
      error:
        "Kipindi chako cha kuingia kimekwisha. Tafadhali ingia tena. / Your login session has expired. Please sign in again.",
    };
  }

  const bodyPayload: Record<string, unknown> = {
    message: params.message,
    conversationId: params.conversationId ?? null,
    branchId: params.branchId ?? null,
  };
  if (params.isRetry) {
    bodyPayload.isRetry = true;
  }

  const { data, error } = await supabase.functions.invoke("mauzo-ai", {
    body: bodyPayload,
  });

  if (error) {
    // Extract structured JSON body from FunctionsHttpError when available
    try {
      const ctx = (error as unknown as { context?: Response }).context;
      if (ctx && typeof ctx.json === "function") {
        const parsed = (await ctx.json()) as SendMauzoAiResponse;
        if (parsed && typeof parsed.error === "string") {
          return {
            ok: false,
            code: parsed.code || "EDGE_FUNCTION_ERROR",
            conversationId: parsed.conversationId,
            error: parsed.error,
          };
        }
      }
    } catch {
      // Fall back to standard message below
    }

    return {
      ok: false,
      code: "NETWORK_OR_FUNCTION_ERROR",
      error:
        error.message ||
        "Imeshindikana kuwasiliana na MAUZO AI kwa sasa. Tafadhali jaribu tena.",
    };
  }

  return (data ?? {
    ok: false,
    code: "EMPTY_RESPONSE",
    error: "Empty response from MAUZO AI.",
  }) as SendMauzoAiResponse;
}
