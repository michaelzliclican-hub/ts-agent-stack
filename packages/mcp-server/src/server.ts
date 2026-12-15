import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import {
  evaluateRefundPolicy,
  executeRefundIdempotent,
  type AgentDatabase,
} from '@ts-agent-stack/core';

export interface SupportMcpServerOptions {
  db: AgentDatabase;
  approvalThresholdUsd?: number;
}

export function createSupportMcpServer(options: SupportMcpServerOptions): McpServer {
  const { db, approvalThresholdUsd = 50 } = options;

  const server = new McpServer({
    name: 'ts-agent-stack-support-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'getOrder',
    {
      title: 'Get Order',
      description: 'Fetch e-commerce order details by order ID.',
      inputSchema: {
        orderId: z.string().min(1).describe('Order ID, e.g. 42'),
      },
    },
    async ({ orderId }) => {
      const order = db.getOrder(orderId);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ found: Boolean(order), order }, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'checkRefundPolicy',
    {
      title: 'Check Refund Policy',
      description: 'Evaluate 30-day return window eligibility and human approval requirement.',
      inputSchema: {
        orderId: z.string().min(1).describe('Order ID to check'),
      },
    },
    async ({ orderId }) => {
      const result = evaluateRefundPolicy(db, orderId, approvalThresholdUsd);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'issueRefund',
    {
      title: 'Issue Refund',
      description: 'Issue an idempotent refund for an eligible order under the approval threshold.',
      inputSchema: {
        orderId: z.string().min(1),
        amountUsd: z.number().positive(),
        reason: z.string().min(3),
      },
    },
    async ({ orderId, amountUsd, reason }) => {
      const policy = evaluateRefundPolicy(db, orderId, approvalThresholdUsd);
      if (!policy.eligible) {
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ error: policy.reason }) }],
        };
      }
      if (policy.requiresHumanApproval) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                status: 'awaiting_approval',
                reason: policy.reason,
              }),
            },
          ],
        };
      }
      const receipt = executeRefundIdempotent(db, {
        orderId,
        amountUsd,
        reason,
        approvedBy: 'mcp-auto-policy',
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(receipt, null, 2) }],
      };
    },
  );

  return server;
}

export async function createConnectedMcpClient(options: SupportMcpServerOptions) {
  const server = createSupportMcpServer(options);
  const client = new Client(
    { name: 'ts-agent-stack-client', version: '1.0.0' },
    { capabilities: {} },
  );

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  return {
    server,
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
