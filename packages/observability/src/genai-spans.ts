import { SpanKind, SpanStatusCode, type Span } from '@opentelemetry/api';
import { getTracer } from './tracer.js';

export interface AgentSpanOptions {
  agentName: string;
  runId: string;
  threadId: string;
  provider: string;
  model: string;
}

export interface ChatSpanOptions {
  model: string;
  provider: string;
  stepIndex: number;
}

export interface ToolSpanOptions {
  toolName: string;
  argsSummary?: string;
}

export async function withAgentSpan<T>(
  options: AgentSpanOptions,
  fn: (span: Span, traceId: string) => Promise<T>,
): Promise<T> {
  const tracer = getTracer();
  return tracer.startActiveSpan(
    `invoke_agent ${options.agentName}`,
    {
      kind: SpanKind.SERVER,
      attributes: {
        'gen_ai.operation.name': 'invoke_agent',
        'gen_ai.agent.name': options.agentName,
        'gen_ai.system': options.provider,
        'gen_ai.request.model': options.model,
        'agent.run_id': options.runId,
        'agent.thread_id': options.threadId,
      },
    },
    async (span) => {
      const traceId = span.spanContext().traceId;
      try {
        const result = await fn(span, traceId);
        span.setStatus({ code: SpanStatusCode.OK });
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        span.setStatus({ code: SpanStatusCode.ERROR, message });
        span.recordException(err instanceof Error ? err : new Error(message));
        throw err;
      } finally {
        span.end();
      }
    },
  );
}

export async function withChatSpan<T>(
  options: ChatSpanOptions,
  fn: (span: Span) => Promise<{
    result: T;
    inputTokens?: number;
    outputTokens?: number;
    finishReason?: string;
  }>,
): Promise<T> {
  const tracer = getTracer();
  return tracer.startActiveSpan(
    'chat',
    {
      kind: SpanKind.CLIENT,
      attributes: {
        'gen_ai.operation.name': 'chat',
        'gen_ai.system': options.provider,
        'gen_ai.request.model': options.model,
        'agent.step_index': options.stepIndex,
      },
    },
    async (span) => {
      try {
        const { result, inputTokens, outputTokens, finishReason } = await fn(span);
        if (typeof inputTokens === 'number') {
          span.setAttribute('gen_ai.usage.input_tokens', inputTokens);
        }
        if (typeof outputTokens === 'number') {
          span.setAttribute('gen_ai.usage.output_tokens', outputTokens);
        }
        if (finishReason) {
          span.setAttribute('gen_ai.response.finish_reason', finishReason);
        }
        span.setStatus({ code: SpanStatusCode.OK });
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        span.setStatus({ code: SpanStatusCode.ERROR, message });
        span.recordException(err instanceof Error ? err : new Error(message));
        throw err;
      } finally {
        span.end();
      }
    },
  );
}

export async function withToolSpan<T>(
  options: ToolSpanOptions,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  const tracer = getTracer();
  return tracer.startActiveSpan(
    `execute_tool ${options.toolName}`,
    {
      kind: SpanKind.INTERNAL,
      attributes: {
        'gen_ai.operation.name': 'execute_tool',
        'gen_ai.tool.name': options.toolName,
        ...(options.argsSummary ? { 'gen_ai.tool.arguments': options.argsSummary } : {}),
      },
    },
    async (span) => {
      try {
        const result = await fn(span);
        span.setStatus({ code: SpanStatusCode.OK });
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        span.setStatus({ code: SpanStatusCode.ERROR, message });
        span.recordException(err instanceof Error ? err : new Error(message));
        throw err;
      } finally {
        span.end();
      }
    },
  );
}
