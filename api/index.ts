import path from 'node:path';
import { getRequestListener } from '@hono/node-server';
import { AgentDatabase } from '@ts-agent-stack/core';
import { initObservability } from '@ts-agent-stack/observability';
import { createApiApp } from '@ts-agent-stack/api';

const dbPath =
  process.env.DATABASE_PATH ??
  (process.env.VERCEL ? '/tmp/agent-stack.db' : path.resolve(process.cwd(), 'data/agent-stack.db'));

const db = new AgentDatabase(dbPath);
const observability = initObservability({
  db: db.db,
  serviceName: process.env.OTEL_SERVICE_NAME ?? 'ts-agent-stack',
});

const app = createApiApp({
  db,
  observability,
  evalReportPath: path.resolve(process.cwd(), 'data/eval-report.json'),
});

export default getRequestListener(app.fetch);
