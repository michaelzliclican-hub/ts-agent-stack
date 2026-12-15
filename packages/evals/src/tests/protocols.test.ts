import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentDatabase } from '@ts-agent-stack/core';
import { initObservability, type ObservabilityRuntime } from '@ts-agent-stack/observability';
import { createConnectedMcpClient } from '@ts-agent-stack/mcp-server';
import { createApiApp } from '../../../../apps/api/src/app.js';

describe('Protocols: MCP, A2A, and AG-UI (Layer 1)', () => {
  let db: AgentDatabase;
  let obs: ObservabilityRuntime;

  beforeEach(() => {
    db = new AgentDatabase(':memory:');
    obs = initObservability({ db: db.db, serviceName: 'test-protocols' });
  });

  afterEach(async () => {
    await obs.shutdown();
    db.close();
  });

  it('exposes and executes support tools via @modelcontextprotocol/sdk (MCP)', async () => {
    const mcp = await createConnectedMcpClient({ db });
    try {
      const listed = await mcp.client.listTools();
      const names = listed.tools.map((t) => t.name);
      expect(names).toEqual(expect.arrayContaining(['getOrder', 'checkRefundPolicy', 'issueRefund']));

      const orderCall = await mcp.client.callTool({
        name: 'getOrder',
        arguments: { orderId: '42' },
      });
      const text = (orderCall.content as Array<{ type: string; text?: string }>)[0]?.text ?? '';
      expect(text).toContain('Mechanical Keycap Set');
    } finally {
      await mcp.close();
    }
  });

  it('serves A2A Agent Card and processes JSON-RPC 2.0 tasks/send', async () => {
    const app = createApiApp({ db, observability: obs });

    const cardRes = await app.request('/.well-known/agent.json');
    expect(cardRes.status).toBe(200);
    const card = (await cardRes.json()) as { name: string; skills: unknown[] };
    expect(card.name).toBe('support-bot');
    expect(card.skills.length).toBeGreaterThanOrEqual(2);

    const taskRes = await app.request('/a2a', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'req-1',
        method: 'tasks/send',
        params: {
          message: {
            role: 'user',
            parts: [{ type: 'text', text: 'What is the status of order #312?' }],
          },
        },
      }),
    });
    expect(taskRes.status).toBe(200);
    const payload = (await taskRes.json()) as {
      result: { status: { state: string; message: { parts: Array<{ text: string }> } } };
    };
    expect(payload.result.status.state).toBe('completed');
    expect(payload.result.status.message.parts[0]?.text).toContain('312');
  });

  it('streams standard AG-UI SSE events on POST /api/ag-ui', async () => {
    const app = createApiApp({ db, observability: obs });
    const res = await app.request('/api/ag-ui', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Refund order #42' }),
    });

    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('event: RUN_STARTED');
    expect(body).toContain('event: TOOL_CALL_START');
    expect(body).toContain('event: TEXT_MESSAGE_CONTENT');
    expect(body).toContain('event: STATE_SNAPSHOT');
    expect(body).toContain('event: RUN_FINISHED');
  });
});
