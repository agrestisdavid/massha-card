// "Only the newest request wins": used by the search so that a slow, older answer never
// overwrites the result of a newer query.

export type SequencedResult<T> = { stale: false; value: T } | { stale: true };

export class LatestOnly {
  private seq = 0;

  /** Starts a new request; every older one becomes stale. */
  next(): number {
    this.seq += 1;
    return this.seq;
  }

  /** True when `token` belongs to the newest request. */
  isLatest(token: number): boolean {
    return token === this.seq;
  }

  /** Marks all running requests as stale (e.g. when the query was cleared). */
  cancel(): void {
    this.seq += 1;
  }

  /**
   * Runs `task` as the newest request. Resolves `{stale: true}` when a newer request
   * started (or cancel() was called) before it finished. Errors of stale requests are
   * swallowed; errors of the newest request are rethrown.
   */
  async run<T>(task: () => Promise<T>): Promise<SequencedResult<T>> {
    const token = this.next();
    try {
      const value = await task();
      return this.isLatest(token) ? { stale: false, value } : { stale: true };
    } catch (err) {
      if (!this.isLatest(token)) return { stale: true };
      throw err;
    }
  }
}

export interface Debounced<A extends unknown[]> {
  (...args: A): void;
  cancel(): void;
  flush(): void;
}

/** Calls `fn` after `ms` without further calls (trailing). */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): Debounced<A> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: A | undefined;
  const debounced = ((...args: A) => {
    pending = args;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      const call = pending;
      pending = undefined;
      if (call) fn(...call);
    }, ms);
  }) as Debounced<A>;
  debounced.cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    pending = undefined;
  };
  debounced.flush = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    const call = pending;
    pending = undefined;
    if (call) fn(...call);
  };
  return debounced;
}
