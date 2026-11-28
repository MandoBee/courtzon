import { registry } from './metrics.js';

/**
 * Curated, numeric-only view of the custom CourtZon metrics for the platform
 * admin UI. Default Node.js metrics (also `courtzon_*`-prefixed) are deliberately
 * excluded, as are all labels and free-text fields. Nothing here reads
 * METRICS_TOKEN or any other environment secret.
 */
const ADMIN_METRIC_NAMES = new Set([
  'courtzon_http_requests_total',
  'courtzon_http_request_duration_seconds_count',
  'courtzon_http_request_duration_seconds_sum',
  'courtzon_aggregate_version_conflicts_total',
]);

export type AdminMetricsSummary = Record<string, number>;

/** In-process registry snapshot; no HTTP scrape, no network, no secrets. */
export async function getAdminMetricsSummary(): Promise<AdminMetricsSummary> {
  const snapshot = await registry.getMetricsAsJSON();
  const summary: AdminMetricsSummary = {};
  for (const name of ADMIN_METRIC_NAMES) summary[name] = 0;

  for (const metric of snapshot) {
    for (const rawSample of metric.values ?? []) {
      // prom-client's declared sample type omits `metricName`, but the runtime
      // getMetricsAsJSON() samples carry it (histograms emit multiple names).
      const sample = rawSample as { metricName?: string; value: number | string };
      const name = sample.metricName;
      if (!name || !ADMIN_METRIC_NAMES.has(name)) continue;
      const value = Number(sample.value);
      if (!Number.isFinite(value)) continue;
      summary[name] = (summary[name] ?? 0) + value;
    }
  }
  return summary;
}
