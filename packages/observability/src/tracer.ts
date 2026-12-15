import { context, trace, SpanStatusCode, type Tracer } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  SimpleSpanProcessor,
  BatchSpanProcessor,
  type ReadableSpan,
  type SpanExporter,
  type SpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import type Database from 'better-sqlite3';
import { SqliteSpanStore, type StoredSpan } from './store.js';

function hrTimeToMs(hr: [number, number]): number {
  return hr[0] * 1000 + hr[1] / 1_000_000;
}

function statusCodeToString(code: SpanStatusCode): 'UNSET' | 'OK' | 'ERROR' {
  if (code === SpanStatusCode.OK) return 'OK';
  if (code === SpanStatusCode.ERROR) return 'ERROR';
  return 'UNSET';
}

export class SqliteSpanExporter implements SpanExporter {
  constructor(private readonly store: SqliteSpanStore) {}

  export(spans: ReadableSpan[], resultCallback: (result: { code: number }) => void): void {
    try {
      for (const span of spans) {
        const ctx = span.spanContext();
        const startTimeMs = hrTimeToMs(span.startTime);
        const endTimeMs = hrTimeToMs(span.endTime);
        const attributes: Record<string, string | number | boolean> = {};
        for (const [k, v] of Object.entries(span.attributes)) {
          if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
            attributes[k] = v;
          } else if (Array.isArray(v)) {
            attributes[k] = JSON.stringify(v);
          }
        }

        const stored: StoredSpan = {
          spanId: ctx.spanId,
          traceId: ctx.traceId,
          parentSpanId: span.parentSpanContext?.spanId ?? null,
          name: span.name,
          kind: span.kind,
          startTimeMs,
          endTimeMs,
          durationMs: Math.max(0.1, Math.round((endTimeMs - startTimeMs) * 100) / 100),
          statusCode: statusCodeToString(span.status.code),
          statusMessage: span.status.message ?? null,
          attributes,
          createdAt: new Date(startTimeMs).toISOString(),
        };
        this.store.insertSpan(stored);
      }
      resultCallback({ code: 0 });
    } catch {
      resultCallback({ code: 1 });
    }
  }

  async shutdown(): Promise<void> {
    // SQLite lifecycle is managed by the caller
  }
}

export interface ObservabilityConfig {
  db: Database.Database;
  serviceName?: string;
  otlpEndpoint?: string;
  otlpHeaders?: Record<string, string>;
}

export interface ObservabilityRuntime {
  tracer: Tracer;
  store: SqliteSpanStore;
  provider: BasicTracerProvider;
  otlpEnabled: boolean;
  shutdown: () => Promise<void>;
}

function parseHeaders(raw?: string): Record<string, string> | undefined {
  if (!raw) return undefined;
  const headers: Record<string, string> = {};
  for (const part of raw.split(',')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      headers[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
    }
  }
  return Object.keys(headers).length > 0 ? headers : undefined;
}

let activeRuntime: ObservabilityRuntime | null = null;
let contextManagerRegistered = false;

export function initObservability(config: ObservabilityConfig): ObservabilityRuntime {
  if (!contextManagerRegistered) {
    const contextManager = new AsyncLocalStorageContextManager();
    contextManager.enable();
    context.setGlobalContextManager(contextManager);
    contextManagerRegistered = true;
  }

  const store = new SqliteSpanStore(config.db);
  const serviceName = config.serviceName ?? process.env.OTEL_SERVICE_NAME ?? 'ts-agent-stack';
  const otlpEndpoint = config.otlpEndpoint ?? process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const otlpHeaders = config.otlpHeaders ?? parseHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS);

  const spanProcessors: SpanProcessor[] = [
    new SimpleSpanProcessor(new SqliteSpanExporter(store)),
  ];

  let otlpEnabled = false;
  if (otlpEndpoint) {
    spanProcessors.push(
      new BatchSpanProcessor(
        new OTLPTraceExporter({
          url: otlpEndpoint,
          headers: otlpHeaders,
        }),
      ),
    );
    otlpEnabled = true;
  }

  const provider = new BasicTracerProvider({
    resource: resourceFromAttributes({
      'service.name': serviceName,
      'service.version': '1.0.0',
    }),
    spanProcessors,
  });

  trace.setGlobalTracerProvider(provider);
  const tracer = provider.getTracer(serviceName, '1.0.0');

  activeRuntime = {
    tracer,
    store,
    provider,
    otlpEnabled,
    shutdown: async () => {
      await provider.shutdown();
    },
  };

  return activeRuntime;
}

export function getTracer(): Tracer {
  if (activeRuntime) return activeRuntime.tracer;
  return trace.getTracer('ts-agent-stack', '1.0.0');
}
