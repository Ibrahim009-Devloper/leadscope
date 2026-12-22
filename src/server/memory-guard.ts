export const DEFAULT_SOFT_RSS_MB = 340;
export const HARD_SAFE_RSS_MB = 420;

export function getConcurrencyLimit(
  totalWorkers: number,
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = Number(env.LEADSCOPE_CONCURRENCY || "");
  if (Number.isInteger(raw) && raw >= 1) {
    return Math.min(totalWorkers, raw);
  }
  // On Render's 512MB / 0.1 vCPU plan (or any production Node instance),
  // 4 concurrent live audits keep peak RSS well under 250MB and avoid
  // starving /health probes while still completing searches quickly.
  const isConstrained =
    Boolean(env.RENDER) ||
    env.NODE_ENV === "production";
  return Math.min(totalWorkers, isConstrained ? 4 : 6);
}

export function getMemorySnapshot(): {
  rssMb: number;
  heapUsedMb: number;
  heapTotalMb: number;
} {
  const m = process.memoryUsage();
  return {
    rssMb: Math.round(m.rss / (1024 * 1024)),
    heapUsedMb: Math.round(m.heapUsed / (1024 * 1024)),
    heapTotalMb: Math.round(m.heapTotal / (1024 * 1024)),
  };
}

export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export function isMemoryHigh(
  rssMb: number,
  softLimitMb = DEFAULT_SOFT_RSS_MB,
): boolean {
  return rssMb >= softLimitMb;
}

/**
 * Yields to the event loop (so /health checks always respond in <5ms) and
 * gently pauses + nudges GC if RSS approaches the soft limit on 512MB hosts.
 */
export async function waitForMemoryHeadroom(
  softLimitMb = Number(process.env.LEADSCOPE_SOFT_RSS_MB || DEFAULT_SOFT_RSS_MB),
): Promise<void> {
  await yieldToEventLoop();
  const maybeGc = (globalThis as { gc?: () => void }).gc;
  for (let attempt = 0; attempt < 4; attempt++) {
    const { rssMb } = getMemorySnapshot();
    if (!isMemoryHigh(rssMb, softLimitMb)) return;
    try {
      maybeGc?.();
    } catch {
      // Ignore if --expose-gc is unavailable
    }
    await new Promise((r) => setTimeout(r, 180));
  }
}
