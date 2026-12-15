import { describe, expect, it } from 'vitest';
import {
  AgentContextSchema,
  ChatTurnRequestSchema,
  OrderSchema,
  SupportResolutionSchema,
} from '@ts-agent-stack/core';

describe('Zod 4 Standard Schemas (Layer 2)', () => {
  it('validates a well-formed Order', () => {
    const parsed = OrderSchema.parse({
      orderId: '42',
      customerEmail: 'maya@example.com',
      customerName: 'Maya Lin',
      itemName: 'Keycap Set',
      amountUsd: 34.99,
      status: 'delivered',
      purchasedDaysAgo: 7,
      vipTier: 'standard',
    });
    expect(parsed.orderId).toBe('42');
    expect(parsed.amountUsd).toBe(34.99);
  });

  it('rejects negative order amounts and invalid emails', () => {
    const res = OrderSchema.safeParse({
      orderId: '42',
      customerEmail: 'not-an-email',
      customerName: 'Maya',
      itemName: 'Item',
      amountUsd: -10,
      status: 'delivered',
      purchasedDaysAgo: 5,
      vipTier: 'standard',
    });
    expect(res.success).toBe(false);
  });

  it('applies defaults on AgentContextSchema', () => {
    const ctx = AgentContextSchema.parse({});
    expect(ctx.tenantId).toBe('acme-store');
    expect(ctx.approvalThresholdUsd).toBe(50);
  });

  it('validates SupportResolutionSchema for Output.object()', () => {
    const res = SupportResolutionSchema.parse({
      intent: 'refund_request',
      orderId: '42',
      actionTaken: 'refund_issued',
      requiresApproval: false,
      summary: 'Issued automatic refund for order #42.',
    });
    expect(res.actionTaken).toBe('refund_issued');
  });

  it('rejects empty ChatTurnRequest prompts', () => {
    expect(ChatTurnRequestSchema.safeParse({ prompt: '' }).success).toBe(false);
  });
});
