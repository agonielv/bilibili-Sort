import { formatDuration } from './duration.js';

// Estimate only the active phase. Sampling uses actual elapsed request time,
// including queue delays and retries. A stalled phase cannot reach zero.
export function estimate(elapsed, fraction, requests) {
  if (requests < 2 || elapsed <= 0 || !(fraction > 0 && fraction < 1)) return '估算中';
  const pace = elapsed / requests;
  return '约 ' + formatDuration(Math.max(1, Math.ceil(pace * (requests / fraction - requests))));
}
export function statistics(stats) {
  return '正常请求 ' + stats.normal + ' · 恢复 ' + stats.recovery + ' · 重试 ' + stats.retry;
}
