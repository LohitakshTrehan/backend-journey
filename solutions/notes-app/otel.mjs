// Starts OpenTelemetry for this process. Call it once, before anything asks for a tracer or a meter.
// With an OTLP endpoint, such as the grafana/otel-lgtm container on http://localhost:4318, spans are sent
// in batches and metrics every exportIntervalMs. Without one, spans still get trace ids for your logs,
// but nothing leaves the process.
import { context, metrics, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { MeterProvider, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { hostname } from 'node:os';

export function startTelemetry({ serviceName, otlpEndpoint = null, exportIntervalMs = 10_000 }) {
  // The context manager lets the current span follow your code through awaits and callbacks.
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  // The propagator reads and writes the W3C traceparent header, so a trace can cross processes.
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());

  // Every span and metric says which service, and which copy of it, sent it.
  const resource = resourceFromAttributes({ 'service.name': serviceName, 'service.instance.id': `${hostname()}-${process.pid}` });
  const tracerProvider = new TracerProvider({
    resource,
    spanProcessors: otlpEndpoint ? [new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ url: `${otlpEndpoint}/v1/traces` }) })] : [],
  });
  const meterProvider = new MeterProvider({
    resource,
    readers: otlpEndpoint
      ? [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter({ url: `${otlpEndpoint}/v1/metrics` }), exportIntervalMillis: exportIntervalMs })]
      : [],
  });
  trace.setGlobalTracerProvider(tracerProvider);
  metrics.setGlobalMeterProvider(meterProvider);

  return {
    tracer: trace.getTracer(serviceName),
    meter: metrics.getMeter(serviceName),
    // Sends whatever is still buffered. Call it on shutdown, or the last few seconds are lost.
    shutdown: () => Promise.all([tracerProvider.shutdown(), meterProvider.shutdown()]),
  };
}
