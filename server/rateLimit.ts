/**
 * Simple per-socket sliding-window rate limiter to protect against event spam.
 */
export class SocketRateLimiter {
  private readonly timestamps = new Map<string, number[]>();
  private readonly maxEvents: number;
  private readonly windowMs: number;

  constructor(maxEvents = 30, windowMs = 5000) {
    this.maxEvents = maxEvents;
    this.windowMs = windowMs;
  }

  allow(socketId: string): boolean {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const list = (this.timestamps.get(socketId) ?? []).filter(
      (t) => t > cutoff
    );
    if (list.length >= this.maxEvents) {
      this.timestamps.set(socketId, list);
      return false;
    }
    list.push(now);
    this.timestamps.set(socketId, list);
    return true;
  }

  clear(socketId: string): void {
    this.timestamps.delete(socketId);
  }
}
