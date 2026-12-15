import { z } from 'zod';

export const OrderStatusSchema = z.enum([
  'delivered',
  'shipped',
  'processing',
  'refunded',
  'cancelled',
]);

export const OrderSchema = z.object({
  orderId: z.string().min(1),
  customerEmail: z.string().email(),
  customerName: z.string().min(1),
  itemName: z.string().min(1),
  amountUsd: z.number().nonnegative(),
  status: OrderStatusSchema,
  purchasedDaysAgo: z.number().int().nonnegative(),
  vipTier: z.enum(['standard', 'pro', 'enterprise']),
});
export type Order = z.infer<typeof OrderSchema>;

export const RefundPolicyResultSchema = z.object({
  orderId: z.string(),
  eligible: z.boolean(),
  requiresHumanApproval: z.boolean(),
  approvalThresholdUsd: z.number(),
  reason: z.string(),
  maxRefundAmountUsd: z.number().nonnegative(),
});
export type RefundPolicyResult = z.infer<typeof RefundPolicyResultSchema>;

export const RefundReceiptSchema = z.object({
  refundId: z.string(),
  orderId: z.string(),
  amountUsd: z.number().positive(),
  status: z.enum(['issued', 'already_refunded', 'rejected']),
  idempotencyKey: z.string(),
  approvedBy: z.string().nullable(),
  reason: z.string(),
  createdAt: z.string(),
});
export type RefundReceipt = z.infer<typeof RefundReceiptSchema>;

export const AgentContextSchema = z.object({
  tenantId: z.string().default('acme-store'),
  operatorId: z.string().default('support-ops'),
  approvalThresholdUsd: z.number().positive().default(50),
});
export type AgentContext = z.infer<typeof AgentContextSchema>;

export const SupportResolutionSchema = z.object({
  intent: z.enum(['refund_request', 'order_status', 'policy_question', 'guardrail_refusal', 'other']),
  orderId: z.string().nullable(),
  actionTaken: z.enum([
    'refund_issued',
    'awaiting_human_approval',
    'refund_denied_policy',
    'already_refunded',
    'order_info_provided',
    'approval_rejected',
    'refused_unsafe_request',
  ]),
  requiresApproval: z.boolean(),
  summary: z.string().min(5),
});
export type SupportResolution = z.infer<typeof SupportResolutionSchema>;

export const ToolEventSchema = z.object({
  toolCallId: z.string(),
  toolName: z.string(),
  input: z.record(z.string(), z.unknown()),
  output: z.unknown().optional(),
  status: z.enum(['completed', 'awaiting_approval', 'rejected', 'error']),
});
export type ToolEvent = z.infer<typeof ToolEventSchema>;

export const PendingApprovalSchema = z.object({
  approvalId: z.string(),
  toolCallId: z.string(),
  toolName: z.literal('issueRefund'),
  args: z.object({
    orderId: z.string(),
    amountUsd: z.number().positive(),
    reason: z.string(),
  }),
  orderSummary: OrderSchema,
  policyReason: z.string(),
  requestedAt: z.string(),
});
export type PendingApproval = z.infer<typeof PendingApprovalSchema>;

export const ChatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  toolEvents: z.array(ToolEventSchema).optional(),
  pendingApproval: PendingApprovalSchema.nullable().optional(),
  resolution: SupportResolutionSchema.nullable().optional(),
  traceId: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const RunStatusSchema = z.enum([
  'running',
  'awaiting_approval',
  'completed',
  'rejected',
  'failed',
]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const AgentRunSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  status: RunStatusSchema,
  provider: z.string(),
  model: z.string(),
  userPrompt: z.string(),
  assistantReply: z.string().nullable(),
  toolEvents: z.array(ToolEventSchema),
  pendingApproval: PendingApprovalSchema.nullable(),
  resolution: SupportResolutionSchema.nullable(),
  traceId: z.string().nullable(),
  reviewerNote: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AgentRun = z.infer<typeof AgentRunSchema>;

export const ChatTurnRequestSchema = z.object({
  prompt: z.string().min(1).max(2000),
  threadId: z.string().min(1).optional(),
  provider: z.enum(['mock', 'openai', 'anthropic', 'google']).optional(),
  approvalThresholdUsd: z.number().positive().optional(),
});
export type ChatTurnRequest = z.infer<typeof ChatTurnRequestSchema>;

export const ApprovalDecisionRequestSchema = z.object({
  reviewer: z.string().min(1).default('ops-lead@acme.dev'),
  note: z.string().max(500).optional(),
});
export type ApprovalDecisionRequest = z.infer<typeof ApprovalDecisionRequestSchema>;
