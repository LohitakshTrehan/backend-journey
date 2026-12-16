import { context, propagation } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';

// What otel.mjs sets up in production: the current span follows async code, and traceparent headers are read.
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
propagation.setGlobalPropagator(new W3CTraceContextPropagator());

// A metric reader that only collects when asked.
class TestReader extends MetricReader {
  async onForceFlush() {}
  async onShutdown() {}
}

// OpenTelemetry for one test, kept in memory: finished spans and collected metrics, sent nowhere.
export function testTelemetry() {
  const exporter = new InMemorySpanExporter();
  const tracerProvider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
  const reader = new TestReader();
  const meterProvider = new MeterProvider({ readers: [reader] });
  return {
    tracer: tracerProvider.getTracer('test'),
    meter: meterProvider.getMeter('test'),
    // Spans that have ended, oldest first.
    spans: () => exporter.getFinishedSpans(),
    // Collects every metric now, and returns the one with this name: { descriptor, dataPoints, ... },
    // where each data point is { attributes, value }. Undefined if there's no such metric.
    async metric(name) {
      const { resourceMetrics } = await reader.collect();
      return resourceMetrics.scopeMetrics.flatMap((scope) => scope.metrics).find((m) => m.descriptor.name === name);
    },
    async shutdown() {
      await Promise.all([tracerProvider.shutdown(), meterProvider.shutdown()]);
    },
  };
}
