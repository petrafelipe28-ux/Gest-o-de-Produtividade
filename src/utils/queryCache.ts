/** Short-lived, bounded cache. Failed requests never become cached results. */
export class QueryCache<T> {
  private entries = new Map<string, { until: number; promise: Promise<T>; value?: T }>();
  constructor(private ttlMs = 15000, private capacity = 20) {}
  peek(key: string): T | undefined {
    const entry = this.entries.get(key);
    return entry && entry.until > Date.now() ? entry.value : undefined;
  }
  get(key: string, loader: () => Promise<T>): Promise<T> {
    const existing = this.entries.get(key);
    if (existing && existing.until > Date.now()) return existing.promise;
    const entry: { until: number; promise: Promise<T>; value?: T } = { until: Date.now() + this.ttlMs, promise: Promise.resolve().then(loader) };
    entry.promise = entry.promise.then(value => { entry.until = Date.now() + this.ttlMs; entry.value = value; return value; }, error => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
      throw error;
    });
    this.entries.delete(key);
    this.entries.set(key, entry);
    while (this.entries.size > this.capacity) this.entries.delete(this.entries.keys().next().value!);
    return entry.promise;
  }
}
