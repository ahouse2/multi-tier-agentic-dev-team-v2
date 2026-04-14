import type {
  HealthCheck,
  HealthMap,
  ProviderHealth,
  ProviderHealthReport,
  ProviderStatus
} from "./types";

const STATUS_RANK: Record<ProviderStatus, number> = {
  error: 3,
  degraded: 2,
  disabled: 1,
  ready: 0
};

export async function collectProviderHealth(checks: Partial<HealthMap> | Record<string, HealthCheck>): Promise<ProviderHealthReport> {
  const entries = await Promise.all(
    Object.entries(checks).map(async ([name, check]) => [name, await check()] as const)
  );

  const byName: Record<string, ProviderHealth> = {};
  const summary = { ready: 0, degraded: 0, disabled: 0, error: 0 };

  let overall: ProviderStatus = "ready";

  for (const [name, result] of entries) {
    byName[name] = result;
    summary[result.status] += 1;
    if (STATUS_RANK[result.status] > STATUS_RANK[overall]) {
      overall = result.status;
    }
  }

  return { checks: byName, summary, overall };
}
