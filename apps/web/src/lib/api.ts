export interface Order {
  orderId: string;
  customerEmail: string;
  customerName: string;
  itemName: string;
  amountUsd: number;
  status: 'delivered' | 'shipped' | 'processing' | 'refunded' | 'cancelled';
  purchasedDaysAgo: number;
  vipTier: 'standard' | 'pro' | 'enterprise';
}

export interface RefundReceipt {
  refundId: string;
  orderId: string;
  amountUsd: number;
  status: 'issued' | 'already_refunded' | 'rejected';
  idempotencyKey: string;
  approvedBy: string | null;
  reason: string;
  createdAt: string;
}

export interface ToolEvent {
  toolCallId: string;
  toolName: string;
  input: Record<string, unknown>;
  output?: unknown;
  status: 'completed' | 'awaiting_approval' | 'rejected' | 'error';
}

export interface PendingApproval {
  approvalId: string;
  toolCallId: string;
  toolName: 'issueRefund';
  args: {
    orderId: string;
    amountUsd: number;
    reason: string;
  };
  orderSummary: Order;
  policyReason: string;
  requestedAt: string;
}

export interface SupportResolution {
  intent: string;
  orderId: string | null;
  actionTaken: string;
  requiresApproval: boolean;
  summary: string;
}

export interface AgentRun {
  id: string;
  threadId: string;
  status: 'running' | 'awaiting_approval' | 'completed' | 'rejected' | 'failed';
  provider: string;
  model: string;
  userPrompt: string;
  assistantReply: string | null;
  toolEvents: ToolEvent[];
  pendingApproval: PendingApproval | null;
  resolution: SupportResolution | null;
  traceId: string | null;
  reviewerNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TraceSummary {
  traceId: string;
  rootSpanName: string;
  agentName: string;
  startTimeMs: number;
  durationMs: number;
  spanCount: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  hasError: boolean;
  createdAt: string;
}

export interface StoredSpan {
  spanId: string;
  traceId: string;
  parentSpanId: string | null;
  name: string;
  durationMs: number;
  offsetMs: number;
  depth: number;
  statusCode: 'UNSET' | 'OK' | 'ERROR';
  statusMessage: string | null;
  attributes: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface TraceDetail {
  summary: TraceSummary;
  spans: StoredSpan[];
}

export interface HealthInfo {
  status: string;
  service: string;
  activeProvider: string;
  activeModel: string;
  otlpEnabled: boolean;
  approvalThresholdUsd: number;
  protocols: string[];
}

export interface EvalReport {
  available?: boolean;
  generatedAt: string;
  threshold: number;
  aggregateScore: number;
  passed: boolean;
  cases: Array<{
    id: string;
    name: string;
    prompt: string;
    score: number;
    passed: boolean;
    durationMs: number;
    toolsCalled: string[];
    scorers: Array<{ name: string; score: number; reason: string }>;
  }>;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getHealth: () => fetchJson<HealthInfo>('/api/health'),
  sendChat: (prompt: string, threadId?: string) =>
    fetchJson<{ run: AgentRun }>('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ prompt, threadId }),
    }),
  listRuns: () => fetchJson<{ runs: AgentRun[] }>('/api/runs'),
  approveRun: (runId: string, reviewer: string, note?: string) =>
    fetchJson<{ run: AgentRun }>(`/api/runs/${runId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ reviewer, note }),
    }),
  rejectRun: (runId: string, reviewer: string, note?: string) =>
    fetchJson<{ run: AgentRun }>(`/api/runs/${runId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reviewer, note }),
    }),
  getOrders: () => fetchJson<{ orders: Order[]; refunds: RefundReceipt[] }>('/api/orders'),
  resetDemo: () =>
    fetchJson<{ ok: boolean; orders: Order[]; refunds: RefundReceipt[] }>('/api/demo/reset', {
      method: 'POST',
    }),
  listTraces: () => fetchJson<{ traces: TraceSummary[]; otlpEnabled: boolean }>('/api/traces'),
  getTrace: (traceId: string) => fetchJson<TraceDetail>(`/api/traces/${traceId}`),
  getMcpTools: () =>
    fetchJson<{ server: string; tools: Array<{ name: string; description?: string }> }>(
      '/api/mcp/tools',
    ),
  getLatestEvals: () => fetchJson<EvalReport>('/api/evals/latest'),
};
