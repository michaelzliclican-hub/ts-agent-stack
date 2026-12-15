import path from 'node:path';
import { serve } from '@hono/node-server';
import { AgentDatabase } from '@ts-agent-stack/core';
import { initObservability } from '@ts-agent-stack/observability';
import { createApiApp } from './app.js';

const port = Number(process.env.API_PORT ?? 3001);
const dbPath = path.resolve(process.cwd(), '../../', process.env.DATABASE_PATH ?? 'data/agent-stack.db');

const db = new AgentDatabase(dbPath);
const observability = initObservability({
  db: db.db,
  serviceName: process.env.OTEL_SERVICE_NAME ?? 'ts-agent-stack',
});

const app = createApiApp({ db, observability });

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`[ts-agent-stack/api] Listening on http://localhost:${info.port}`);
  console.log(`[ts-agent-stack/api] SQLite DB: ${dbPath}`);
  console.log(`[ts-agent-stack/api] OTLP Export: ${observability.otlpEnabled ? 'enabled' : 'local SQLite only'}`);
});
