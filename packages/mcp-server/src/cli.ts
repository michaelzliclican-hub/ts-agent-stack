import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AgentDatabase } from '@ts-agent-stack/core';
import { createSupportMcpServer } from './server.js';

const dbPath = process.env.DATABASE_PATH ?? './data/agent-stack.db';
const db = new AgentDatabase(dbPath);
const server = createSupportMcpServer({
  db,
  approvalThresholdUsd: Number(process.env.REFUND_APPROVAL_THRESHOLD_USD ?? 50),
});

const transport = new StdioServerTransport();
await server.connect(transport);
