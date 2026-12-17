export interface ExtraCostReport {
  id: string;
  loadMs: number;
  heapMb: number | null;
  loadedAt: string;
}

const reports = new Map<string, ExtraCostReport>();

export function getHeapUsedMb(): number | null {
  try {
    const perf = performance as unknown as { memory?: { usedJSHeapSize?: number } };
    if (perf?.memory?.usedJSHeapSize) {
      return Math.round((perf.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10;
    }
  } catch {
    // Not supported in all browsers
  }
  return null;
}

export function recordExtraLoadCost(id: string, startMs: number): ExtraCostReport {
  const loadMs = Math.max(0, Math.round((performance.now() - startMs) * 10) / 10);
  const report: ExtraCostReport = {
    id,
    loadMs,
    heapMb: getHeapUsedMb(),
    loadedAt: new Date().toISOString(),
  };
  reports.set(id, report);
  return report;
}

export function getExtraCostReports(): ExtraCostReport[] {
  return Array.from(reports.values());
}
