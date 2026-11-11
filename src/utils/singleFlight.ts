/** Shares only simultaneous work. Completed results are never cached. */
export class SingleFlight<T> {
  private pending = new Map<string, Promise<T>>();
  run(key: string, loader: () => Promise<T>): Promise<T> {
    const existing = this.pending.get(key);
    if (existing) return existing;
    const promise = Promise.resolve().then(loader).finally(() => {
      if (this.pending.get(key) === promise) this.pending.delete(key);
    });
    this.pending.set(key, promise);
    return promise;
  }
}
