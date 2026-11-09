/** Short-lived, bounded cache. Failed requests never become cached results. */
export class QueryCache<T> {
  private entries = new Map<string, { until: number; promise: Promise<T> }>();
  constructor(private ttlMs = 15000, private capacity = 20) {}
  get(key: string, loader: () => Promise<T>): Promise<T> {
    const existing = this.entries.get(key);
    if (existing && existing.until > Date.now()) return existing.promise;
    const entry = { until: Date.now() + this.ttlMs, promise: Promise.resolve().then(loader) };
    entry.promise = entry.promise.then(value => { entry.until = Date.now() + this.ttlMs; return value; }, error => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
      throw error;
    });
    this.entries.delete(key);
    this.entries.set(key, entry);
    while (this.entries.size > this.capacity) this.entries.delete(this.entries.keys().next().value!);
    return entry.promise;
  }
}
