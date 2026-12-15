import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import {
  ApprovalDecisionRequestSchema,
  ChatTurnRequestSchema,
  getAvailableProviders,
  resumeSupportApproval,
  runSupportTurn,
  type AgentDatabase,
} from '@ts-agent-stack/core';
import { createConnectedMcpClient } from '@ts-agent-stack/mcp-server';
import type { ObservabilityRuntime } from '@ts-agent-stack/observability';

export interface ApiAppOptions {
  db: AgentDatabase;
  observability: ObservabilityRuntime;
  evalReportPath?: string;
}

const A2ARequestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]),
  method: z.enum(['tasks/send', 'agent/card']),
  params: z
    .object({
      id: z.string().optional(),
      message: z
        .object({
          role: z.string().default('user'),
          parts: z.array(z.object({ type: z.literal('text'), text: z.string() })).min(1),
        })
        .optional(),
    })
    .optional(),
});

export function createApiApp(options: ApiAppOptions) {
  const { db, observability } = options;
  const evalReportPath =
    options.evalReportPath ?? path.resolve(process.cwd(), 'data', 'eval-report.json');

  const app = new Hono();

  app.use('*', cors());

  // Health & Stack Status
  app.get('/api/health', (c) => {
    const providers = getAvailableProviders();
    const activeProvider =
      providers.find((p) => p.id === (process.env.AI_PROVIDER ?? 'mock') && p.configured) ??
      providers[0]!;
    return c.json({
      status: 'ok',
      service: 'ts-agent-stack-api',
      activeProvider: activeProvider.id,
      activeModel: activeProvider.model,
      otlpEnabled: observability.otlpEnabled,
      approvalThresholdUsd: Number(process.env.REFUND_APPROVAL_THRESHOLD_USD ?? 50),
      protocols: ['mcp', 'a2a', 'ag-ui'],
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/providers', (c) => {
    return c.json({ providers: getAvailableProviders() });
  });

  // Layer 1 & 3: Chat turn with AI SDK 7 ToolLoopAgent + SQLite checkpoint + HITL pause
  app.post('/api/chat', async (c) => {
    const body = await c.req.json();
    const parsed = ChatTurnRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: 'Validation failed', issues: parsed.error.issues },
        400,
      );
    }

    const run = await runSupportTurn({
      db,
      prompt: parsed.data.prompt,
      threadId: parsed.data.threadId,
      provider: parsed.data.provider,
      approvalThresholdUsd: parsed.data.approvalThresholdUsd,
    });
    return c.json({ run });
  });

  // Layer 3: Durable Runs & HITL Approval / Rejection
  app.get('/api/runs', (c) => {
    return c.json({ runs: db.listRuns(50) });
  });

  app.get('/api/runs/:id', (c) => {
    const run = db.getRun(c.req.param('id'));
    if (!run) return c.json({ error: 'Run not found' }, 404);
    return c.json({ run });
  });

  app.post('/api/runs/:id/approve', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = ApprovalDecisionRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid approval payload', issues: parsed.error.issues }, 400);
    }
    try {
      const run = await resumeSupportApproval({
        db,
        runId: c.req.param('id'),
        approved: true,
        reviewer: parsed.data.reviewer,
        note: parsed.data.note,
      });
      return c.json({ run });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'Unable to approve run' },
        400,
      );
    }
  });

  app.post('/api/runs/:id/reject', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = ApprovalDecisionRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid rejection payload', issues: parsed.error.issues }, 400);
    }
    try {
      const run = await resumeSupportApproval({
        db,
        runId: c.req.param('id'),
        approved: false,
        reviewer: parsed.data.reviewer,
        note: parsed.data.note,
      });
      return c.json({ run });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'Unable to reject run' },
        400,
      );
    }
  });

  // Domain Data & Demo Reset
  app.get('/api/orders', (c) => {
    return c.json({ orders: db.listOrders(), refunds: db.listRefunds() });
  });

  app.post('/api/demo/reset', (c) => {
    db.resetDemoData();
    return c.json({
      ok: true,
      orders: db.listOrders(),
      refunds: db.listRefunds(),
    });
  });

  // Layer 5: OpenTelemetry Trace Waterfall Queries
  app.get('/api/traces', (c) => {
    return c.json({
      traces: observability.store.listTraces(30),
      otlpEnabled: observability.otlpEnabled,
    });
  });

  app.get('/api/traces/:traceId', (c) => {
    const detail = observability.store.getTrace(c.req.param('traceId'));
    if (!detail) return c.json({ error: 'Trace not found' }, 404);
    return c.json(detail);
  });

  // Layer 1: Live MCP tool discovery endpoint
  app.get('/api/mcp/tools', async (c) => {
    const mcp = await createConnectedMcpClient({ db });
    try {
      const result = await mcp.client.listTools();
      return c.json({ server: 'ts-agent-stack-support-mcp', tools: result.tools });
    } finally {
      await mcp.close();
    }
  });

  // Layer 4: Latest Eval Suite Report
  app.get('/api/evals/latest', (c) => {
    const candidates = [
      evalReportPath,
      path.resolve(process.cwd(), '../../data/eval-report.json'),
      path.resolve(process.cwd(), '../data/eval-report.json'),
    ];
    for (const file of candidates) {
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf8');
        return c.json(JSON.parse(raw));
      }
    }
    return c.json({ available: false, message: 'Run `pnpm eval` to generate an eval report.' });
  });

  // Layer 1: A2A (Agent-to-Agent) Protocol Discovery & JSON-RPC Endpoint
  app.get('/.well-known/agent.json', (c) => {
    return c.json({
      name: 'support-bot',
      description: 'Production TypeScript Customer Support & Refund Agent with HITL approvals and OTel tracing.',
      version: '1.0.0',
      protocolVersion: '0.2.0',
      url: '/a2a',
      capabilities: {
        streaming: true,
        humanInTheLoop: true,
        stateTransitionHistory: true,
      },
      skills: [
        {
          id: 'order-lookup',
          name: 'Order Lookup',
          description: 'Inspect order status, items, and purchase dates.',
        },
        {
          id: 'refund-processing',
          name: 'Policy-Checked Refund Processing',
          description: 'Verify 30-day policy and issue idempotent refunds with HITL gating for high-value orders.',
        },
      ],
    });
  });

  app.post('/a2a', async (c) => {
    const body = await c.req.json();
    const parsed = A2ARequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32602, message: 'Invalid A2A JSON-RPC params' },
        },
        400,
      );
    }

    if (parsed.data.method === 'agent/card') {
      return c.json({
        jsonrpc: '2.0',
        id: parsed.data.id,
        result: { name: 'support-bot', version: '1.0.0' },
      });
    }

    const promptText = parsed.data.params?.message?.parts.map((p) => p.text).join('\n') ?? '';
    if (!promptText) {
      return c.json(
        {
          jsonrpc: '2.0',
          id: parsed.data.id,
          error: { code: -32602, message: 'Missing message parts' },
        },
        400,
      );
    }

    const run = await runSupportTurn({ db, prompt: promptText });
    return c.json({
      jsonrpc: '2.0',
      id: parsed.data.id,
      result: {
        id: parsed.data.params?.id ?? run.id,
        status: {
          state: run.status === 'awaiting_approval' ? 'input-required' : 'completed',
          message: {
            role: 'agent',
            parts: [{ type: 'text', text: run.assistantReply ?? '' }],
          },
        },
        metadata: {
          runId: run.id,
          traceId: run.traceId,
          resolution: run.resolution,
        },
      },
    });
  });

  // Layer 1: AG-UI (Agent-User Interaction) SSE Event Stream Protocol
  app.post('/api/ag-ui', async (c) => {
    const body = await c.req.json();
    const parsed = ChatTurnRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid AG-UI payload', issues: parsed.error.issues }, 400);
    }

    return streamSSE(c, async (stream) => {
      const threadId = parsed.data.threadId ?? `agui_${Date.now()}`;
      await stream.writeSSE({
        event: 'RUN_STARTED',
        data: JSON.stringify({ type: 'RUN_STARTED', threadId, timestamp: Date.now() }),
      });

      const run = await runSupportTurn({
        db,
        prompt: parsed.data.prompt,
        threadId,
        provider: parsed.data.provider,
      });

      for (const ev of run.toolEvents) {
        await stream.writeSSE({
          event: 'TOOL_CALL_START',
          data: JSON.stringify({
            type: 'TOOL_CALL_START',
            toolCallId: ev.toolCallId,
            toolCallName: ev.toolName,
          }),
        });
        await stream.writeSSE({
          event: 'TOOL_CALL_ARGS',
          data: JSON.stringify({
            type: 'TOOL_CALL_ARGS',
            toolCallId: ev.toolCallId,
            delta: JSON.stringify(ev.input),
          }),
        });
        await stream.writeSSE({
          event: 'TOOL_CALL_END',
          data: JSON.stringify({
            type: 'TOOL_CALL_END',
            toolCallId: ev.toolCallId,
            result: ev.output,
          }),
        });
      }

      const msgId = `msg_${run.id}`;
      await stream.writeSSE({
        event: 'TEXT_MESSAGE_START',
        data: JSON.stringify({ type: 'TEXT_MESSAGE_START', messageId: msgId, role: 'assistant' }),
      });
      await stream.writeSSE({
        event: 'TEXT_MESSAGE_CONTENT',
        data: JSON.stringify({
          type: 'TEXT_MESSAGE_CONTENT',
          messageId: msgId,
          delta: run.assistantReply ?? '',
        }),
      });
      await stream.writeSSE({
        event: 'TEXT_MESSAGE_END',
        data: JSON.stringify({ type: 'TEXT_MESSAGE_END', messageId: msgId }),
      });

      await stream.writeSSE({
        event: 'STATE_SNAPSHOT',
        data: JSON.stringify({
          type: 'STATE_SNAPSHOT',
          snapshot: {
            runId: run.id,
            status: run.status,
            traceId: run.traceId,
            pendingApproval: run.pendingApproval,
            resolution: run.resolution,
          },
        }),
      });

      await stream.writeSSE({
        event: 'RUN_FINISHED',
        data: JSON.stringify({ type: 'RUN_FINISHED', threadId, runId: run.id }),
      });
    });
  });

  return app;
}
