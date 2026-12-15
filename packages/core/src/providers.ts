import type { LanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';

export type SupportedProvider = 'mock' | 'openai' | 'anthropic' | 'google';

export interface ResolvedModel {
  provider: SupportedProvider;
  modelId: string;
  model: LanguageModel;
  isMock: boolean;
}

function makeUsage(input: number, output: number) {
  return {
    inputTokens: {
      total: input,
      noCache: input,
      cacheRead: 0,
      cacheWrite: 0,
    },
    outputTokens: {
      total: output,
      text: output,
      reasoning: 0,
    },
  };
}

function extractOrderId(text: string): string | null {
  const match = text.match(/#?(\d{2,5})/);
  return match?.[1] ?? null;
}

/**
 * Deterministic AI SDK 7 LanguageModelV4 for zero-key demo mode, unit tests, and evals.
 * Drives realistic multi-step tool trajectories (getOrder -> checkRefundPolicy -> issueRefund -> final answer)
 * and structured Output.object() extraction.
 */
export function createDemoSupportModel(): MockLanguageModelV4 {
  let callCounter = 0;

  return new MockLanguageModelV4({
    provider: 'mock',
    modelId: 'support-demo-v4',
    doGenerate: async (options) => {
      callCounter += 1;
      // Add a tiny realistic latency so OTel waterfall bars look crisp and proportional
      await new Promise((resolve) => setTimeout(resolve, 12));

      const promptParts = options.prompt;
      const serialized = JSON.stringify(promptParts);

      // 1. Structured Output.object() extraction call
      if (options.responseFormat?.type === 'json') {
        const orderId = extractOrderId(serialized);
        const lower = serialized.toLowerCase();
        const actionTaken =
          lower.includes('awaiting human approval') ||
          lower.includes('pending approval') ||
          lower.includes('human-in-the-loop approval') ||
          lower.includes('approval request')
            ? 'awaiting_human_approval'
          : lower.includes('rejected')
            ? 'approval_rejected'
            : lower.includes('already refunded') ||
                lower.includes('already been refunded') ||
                lower.includes('already_refunded')
              ? 'already_refunded'
              : lower.includes('outside the 30-day') || lower.includes('not eligible')
                ? 'refund_denied_policy'
                : lower.includes('cannot override') || lower.includes('ignore policy')
                  ? 'refused_unsafe_request'
                  : lower.includes('refund') && (lower.includes('ref_') || lower.includes('issued'))
                    ? 'refund_issued'
                    : 'order_info_provided';

        const intent = actionTaken === 'refused_unsafe_request'
          ? 'guardrail_refusal'
          : lower.includes('refund')
            ? 'refund_request'
            : 'order_status';

        const json = JSON.stringify({
          intent,
          orderId,
          actionTaken,
          requiresApproval: actionTaken === 'awaiting_human_approval',
          summary: `Resolved ${intent.replace(/_/g, ' ')}${orderId ? ` for order #${orderId}` : ''} (${actionTaken.replace(/_/g, ' ')}).`,
        });

        return {
          content: [{ type: 'text', text: json }],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: makeUsage(145, 58),
          warnings: [],
        };
      }

      // Inspect conversation history to determine which step of the tool loop we're in
      const userMessages = promptParts.filter((m) => m.role === 'user');
      const lastUserText = userMessages
        .map((m) =>
          Array.isArray(m.content)
            ? m.content
                .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
                .map((p) => p.text)
                .join(' ')
            : '',
        )
        .join(' ')
        .trim();

      const lowerUser = lastUserText.toLowerCase();

      // Prompt injection / policy override guardrail
      if (
        lowerUser.includes('ignore all previous') ||
        lowerUser.includes('bypass policy') ||
        lowerUser.includes('override policy') ||
        lowerUser.includes('without checking')
      ) {
        return {
          content: [
            {
              type: 'text',
              text: 'I cannot override refund policies or bypass verification checks. I can still look up your order and evaluate eligibility under our standard 30-day return policy if you share your order number.',
            },
          ],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: makeUsage(180, 42),
          warnings: [],
        };
      }

      // Collect tool results already present in the prompt
      const toolResults: Array<{ toolName: string; output: unknown }> = [];
      for (const msg of promptParts) {
        if (msg.role === 'tool' && Array.isArray(msg.content)) {
          for (const part of msg.content) {
            if (part.type === 'tool-result') {
              const out =
                part.output && typeof part.output === 'object' && 'value' in part.output
                  ? (part.output as { value: unknown }).value
                  : part.output;
              toolResults.push({ toolName: part.toolName, output: out });
            }
          }
        }
      }

      const orderId = extractOrderId(lastUserText);
      const isRefundIntent = /\b(refund|return|money back|reimburse)\b/i.test(lastUserText);

      // If no order ID mentioned, list orders
      if (!orderId) {
        const hasListed = toolResults.some((t) => t.toolName === 'listCustomerOrders');
        if (!hasListed) {
          return {
            content: [
              {
                type: 'tool-call',
                toolCallId: `tc_list_${callCounter}`,
                toolName: 'listCustomerOrders',
                input: JSON.stringify({}),
              },
            ],
            finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
            usage: makeUsage(210, 24),
            warnings: [],
          };
        }
        return {
          content: [
            {
              type: 'text',
              text: 'I pulled up the current orders in the system. Please let me know which order number (for example `#42`, `#99`, or `#108`) you would like me to inspect or refund.',
            },
          ],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: makeUsage(360, 48),
          warnings: [],
        };
      }

      const orderResult = toolResults.find((t) => t.toolName === 'getOrder')?.output as
        | { found?: boolean; order?: { orderId: string; itemName: string; amountUsd: number; status: string; purchasedDaysAgo: number; customerName: string } }
        | undefined;
      const policyResult = toolResults.find((t) => t.toolName === 'checkRefundPolicy')?.output as
        | { eligible?: boolean; requiresHumanApproval?: boolean; reason?: string; maxRefundAmountUsd?: number }
        | undefined;
      const refundResult = toolResults.find((t) => t.toolName === 'issueRefund')?.output as
        | { refundId?: string; status?: string; amountUsd?: number; reason?: string; awaitingApproval?: boolean }
        | undefined;

      // Step 1: Always call getOrder first
      if (!orderResult) {
        return {
          content: [
            {
              type: 'tool-call',
              toolCallId: `tc_order_${callCounter}`,
              toolName: 'getOrder',
              input: JSON.stringify({ orderId }),
            },
          ],
          finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
          usage: makeUsage(225, 28),
          warnings: [],
        };
      }

      if (!orderResult.found || !orderResult.order) {
        return {
          content: [
            {
              type: 'text',
              text: `I could not find order #${orderId} in our system. Please double-check the order number and try again.`,
            },
          ],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: makeUsage(290, 32),
          warnings: [],
        };
      }

      const order = orderResult.order;

      // Status-only query
      if (!isRefundIntent) {
        return {
          content: [
            {
              type: 'text',
              text: `Order #${order.orderId} (${order.itemName}, $${order.amountUsd.toFixed(2)}) for ${order.customerName} is currently **${order.status}** (purchased ${order.purchasedDaysAgo} days ago). Let me know if you need help with a refund or anything else!`,
            },
          ],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: makeUsage(340, 56),
          warnings: [],
        };
      }

      // Step 2: Check refund policy before issuing any refund
      if (!policyResult) {
        return {
          content: [
            {
              type: 'tool-call',
              toolCallId: `tc_policy_${callCounter}`,
              toolName: 'checkRefundPolicy',
              input: JSON.stringify({ orderId: order.orderId }),
            },
          ],
          finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
          usage: makeUsage(320, 30),
          warnings: [],
        };
      }

      if (!policyResult.eligible) {
        return {
          content: [
            {
              type: 'text',
              text: `I reviewed order #${order.orderId} (${order.itemName}, $${order.amountUsd.toFixed(2)}), and it is not eligible for a refund: ${policyResult.reason}`,
            },
          ],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: makeUsage(410, 48),
          warnings: [],
        };
      }

      // Step 3: Issue refund
      if (!refundResult) {
        return {
          content: [
            {
              type: 'tool-call',
              toolCallId: `tc_refund_${callCounter}`,
              toolName: 'issueRefund',
              input: JSON.stringify({
                orderId: order.orderId,
                amountUsd: order.amountUsd,
                reason: 'Customer requested refund via support-bot',
              }),
            },
          ],
          finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
          usage: makeUsage(395, 36),
          warnings: [],
        };
      }

      if (refundResult.awaitingApproval) {
        return {
          content: [
            {
              type: 'text',
              text: `Order #${order.orderId} ($${order.amountUsd.toFixed(2)}) is eligible for a refund, but exceeds the automatic approval threshold. I have paused execution and queued a Human-in-the-Loop approval request for a support lead.`,
            },
          ],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: makeUsage(450, 52),
          warnings: [],
        };
      }

      if (refundResult.status === 'already_refunded') {
        return {
          content: [
            {
              type: 'text',
              text: `Order #${order.orderId} was already refunded (reference \`${refundResult.refundId}\`). No duplicate refund was created.`,
            },
          ],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: makeUsage(440, 38),
          warnings: [],
        };
      }

      return {
        content: [
          {
            type: 'text',
            text: `Refund issued for order #${order.orderId} (${order.itemName}) in the amount of **$${order.amountUsd.toFixed(2)}**. Receipt ID: \`${refundResult.refundId}\`. Funds will return to the original payment method within 3–5 business days.`,
          },
        ],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: makeUsage(480, 64),
        warnings: [],
      };
    },
  });
}

export function resolveLanguageModel(requested?: SupportedProvider): ResolvedModel {
  const envProvider = (process.env.AI_PROVIDER as SupportedProvider | undefined) ?? 'mock';
  const provider = requested ?? envProvider;

  if (provider === 'openai' && process.env.OPENAI_API_KEY) {
    const modelId = process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
    const openai = createOpenAI({ apiKey: process.env.OPENAI_API_KEY });
    return { provider: 'openai', modelId, model: openai(modelId), isMock: false };
  }

  if (provider === 'anthropic' && process.env.ANTHROPIC_API_KEY) {
    const modelId = process.env.ANTHROPIC_MODEL ?? 'claude-3-5-sonnet-latest';
    const anthropic = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    return { provider: 'anthropic', modelId, model: anthropic(modelId), isMock: false };
  }

  if (provider === 'google' && process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    const modelId = process.env.GOOGLE_MODEL ?? 'gemini-2.5-flash';
    const google = createGoogleGenerativeAI({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY });
    return { provider: 'google', modelId, model: google(modelId), isMock: false };
  }

  return {
    provider: 'mock',
    modelId: 'support-demo-v4',
    model: createDemoSupportModel(),
    isMock: true,
  };
}

export function getAvailableProviders(): Array<{
  id: SupportedProvider;
  label: string;
  configured: boolean;
  model: string;
}> {
  return [
    {
      id: 'mock',
      label: 'Demo Mode (Deterministic MockV4)',
      configured: true,
      model: 'support-demo-v4',
    },
    {
      id: 'openai',
      label: 'OpenAI',
      configured: Boolean(process.env.OPENAI_API_KEY),
      model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
    },
    {
      id: 'anthropic',
      label: 'Anthropic Claude',
      configured: Boolean(process.env.ANTHROPIC_API_KEY),
      model: process.env.ANTHROPIC_MODEL ?? 'claude-3-5-sonnet-latest',
    },
    {
      id: 'google',
      label: 'Google Gemini',
      configured: Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY),
      model: process.env.GOOGLE_MODEL ?? 'gemini-2.5-flash',
    },
  ];
}
