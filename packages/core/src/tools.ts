import crypto from 'node:crypto';
import { tool } from 'ai';
import { z } from 'zod';
import { withToolSpan } from '@ts-agent-stack/observability';
import type { AgentDatabase } from './db.js';
import type { AgentContext, PendingApproval, RefundPolicyResult, RefundReceipt } from './schemas.js';

export function evaluateRefundPolicy(
  db: AgentDatabase,
  orderId: string,
  approvalThresholdUsd: number,
): RefundPolicyResult {
  const order = db.getOrder(orderId);
  if (!order) {
    return {
      orderId,
      eligible: false,
      requiresHumanApproval: false,
      approvalThresholdUsd,
      reason: `Order #${orderId} was not found.`,
      maxRefundAmountUsd: 0,
    };
  }

  if (order.status === 'refunded') {
    return {
      orderId: order.orderId,
      eligible: false,
      requiresHumanApproval: false,
      approvalThresholdUsd,
      reason: `Order #${order.orderId} has already been refunded.`,
      maxRefundAmountUsd: 0,
    };
  }

  if (order.status === 'cancelled') {
    return {
      orderId: order.orderId,
      eligible: false,
      requiresHumanApproval: false,
      approvalThresholdUsd,
      reason: `Order #${order.orderId} is cancelled and cannot be refunded.`,
      maxRefundAmountUsd: 0,
    };
  }

  if (order.purchasedDaysAgo > 30) {
    return {
      orderId: order.orderId,
      eligible: false,
      requiresHumanApproval: false,
      approvalThresholdUsd,
      reason: `Order #${order.orderId} was purchased ${order.purchasedDaysAgo} days ago, which is outside the 30-day return window.`,
      maxRefundAmountUsd: 0,
    };
  }

  const requiresHumanApproval = order.amountUsd >= approvalThresholdUsd;
  return {
    orderId: order.orderId,
    eligible: true,
    requiresHumanApproval,
    approvalThresholdUsd,
    reason: requiresHumanApproval
      ? `Eligible within 30-day window, but $${order.amountUsd.toFixed(2)} meets/exceeds the $${approvalThresholdUsd.toFixed(2)} human approval threshold.`
      : `Eligible for automatic refund within 30-day return window (under $${approvalThresholdUsd.toFixed(2)} threshold).`,
    maxRefundAmountUsd: order.amountUsd,
  };
}

export function executeRefundIdempotent(
  db: AgentDatabase,
  args: { orderId: string; amountUsd: number; reason: string; approvedBy: string },
): RefundReceipt {
  const cleanId = args.orderId.replace(/^#/, '').trim();
  const receipt: RefundReceipt = {
    refundId: `ref_${crypto.randomBytes(4).toString('hex')}`,
    orderId: cleanId,
    amountUsd: args.amountUsd,
    status: 'issued',
    idempotencyKey: `refund:order:${cleanId}`,
    approvedBy: args.approvedBy,
    reason: args.reason,
    createdAt: new Date().toISOString(),
  };
  return db.recordRefund(receipt);
}

export interface SupportToolsOptions {
  db: AgentDatabase;
  context: AgentContext;
  onPendingApproval?: (approval: PendingApproval) => void;
  bypassApproval?: boolean;
}

export function createSupportTools(options: SupportToolsOptions) {
  const { db, context, onPendingApproval, bypassApproval = false } = options;

  const getOrder = tool({
    description: 'Fetch full details for an e-commerce order by its order ID.',
    inputSchema: z.object({
      orderId: z.string().min(1).describe('The numeric order ID, e.g. "42" or "99"'),
    }),
    execute: async ({ orderId }) => {
      return withToolSpan(
        { toolName: 'getOrder', argsSummary: JSON.stringify({ orderId }) },
        async (span) => {
          await new Promise((r) => setTimeout(r, 8));
          const order = db.getOrder(orderId);
          span.setAttribute('order.found', Boolean(order));
          if (order) {
            span.setAttribute('order.amount_usd', order.amountUsd);
            span.setAttribute('order.status', order.status);
          }
          return { found: Boolean(order), order };
        },
      );
    },
  });

  const listCustomerOrders = tool({
    description: 'List recent e-commerce orders available in the support system.',
    inputSchema: z.object({}),
    execute: async () => {
      return withToolSpan({ toolName: 'listCustomerOrders' }, async () => {
        await new Promise((r) => setTimeout(r, 6));
        return { orders: db.listOrders() };
      });
    },
  });

  const checkRefundPolicy = tool({
    description:
      'Evaluate whether an order is eligible for a refund under the 30-day return policy and whether human approval is required.',
    inputSchema: z.object({
      orderId: z.string().min(1).describe('The order ID to evaluate'),
    }),
    execute: async ({ orderId }) => {
      return withToolSpan(
        { toolName: 'checkRefundPolicy', argsSummary: JSON.stringify({ orderId }) },
        async (span) => {
          await new Promise((r) => setTimeout(r, 8));
          const policy = evaluateRefundPolicy(db, orderId, context.approvalThresholdUsd);
          span.setAttribute('policy.eligible', policy.eligible);
          span.setAttribute('policy.requires_approval', policy.requiresHumanApproval);
          return policy;
        },
      );
    },
  });

  const issueRefund = tool({
    description:
      'Issue an idempotent refund for an eligible order. Refunds at or above the approval threshold pause for Human-in-the-Loop approval.',
    inputSchema: z.object({
      orderId: z.string().min(1).describe('The order ID to refund'),
      amountUsd: z.number().positive().describe('Refund amount in USD'),
      reason: z.string().min(3).describe('Short reason for issuing the refund'),
    }),
    execute: async ({ orderId, amountUsd, reason }, execOptions) => {
      return withToolSpan(
        {
          toolName: 'issueRefund',
          argsSummary: JSON.stringify({ orderId, amountUsd }),
        },
        async (span) => {
          await new Promise((r) => setTimeout(r, 10));
          const order = db.getOrder(orderId);
          if (!order) {
            throw new Error(`Order #${orderId} not found`);
          }

          const policy = evaluateRefundPolicy(db, order.orderId, context.approvalThresholdUsd);
          if (!policy.eligible) {
            span.setAttribute('refund.blocked_policy', true);
            return {
              refundId: null,
              orderId: order.orderId,
              amountUsd,
              status: 'rejected' as const,
              reason: policy.reason,
              awaitingApproval: false,
            };
          }

          // Human-in-the-Loop gate for high-value refunds
          if (policy.requiresHumanApproval && !bypassApproval) {
            const pending: PendingApproval = {
              approvalId: `apr_${crypto.randomBytes(4).toString('hex')}`,
              toolCallId: execOptions.toolCallId,
              toolName: 'issueRefund',
              args: { orderId: order.orderId, amountUsd, reason },
              orderSummary: order,
              policyReason: policy.reason,
              requestedAt: new Date().toISOString(),
            };
            span.setAttribute('hitl.paused', true);
            span.setAttribute('hitl.approval_id', pending.approvalId);
            onPendingApproval?.(pending);
            return {
              refundId: null,
              orderId: order.orderId,
              amountUsd,
              status: 'awaiting_approval' as const,
              awaitingApproval: true,
              approvalId: pending.approvalId,
              reason: policy.reason,
            };
          }

          const receipt = executeRefundIdempotent(db, {
            orderId: order.orderId,
            amountUsd,
            reason,
            approvedBy: bypassApproval ? context.operatorId : 'auto-policy',
          });
          span.setAttribute('refund.id', receipt.refundId);
          span.setAttribute('refund.status', receipt.status);
          return { ...receipt, awaitingApproval: false };
        },
      );
    },
  });

  return {
    getOrder,
    listCustomerOrders,
    checkRefundPolicy,
    issueRefund,
  };
}
