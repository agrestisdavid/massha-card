// Shares in-flight and recent queue reads between views by player and medium.
// A refresh keeps the last successful answer visible until its replacement arrives.

import type { QueueInfo } from "./types.ts";

export type QueueStatus = "loading" | "ready" | "error";

/**
 * Age up to which a consumer that shows the queue's next item reuses a finished answer for a
 * new medium or on first show (requests of several views in the same update share anyway).
 */
export const QUEUE_SHARE_MS = 1000;

/** State of the queue request for one player and medium. */
export interface QueueSnapshot {
  readonly key: string;
  readonly status: QueueStatus;
  /** Last answer for this key (kept while a refresh of the same key runs). */
  readonly queue: QueueInfo | undefined;
  /** Time of the request (ms since epoch). */
  readonly at: number;
}

interface Entry {
  key: string;
  status: QueueStatus;
  queue: QueueInfo | undefined;
  at: number;
  promise: Promise<QueueInfo | undefined>;
}

export class QueueCache {
  private readonly entries = new Map<string, Entry>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** Snapshot for `entityId` when it belongs to `key`. */
  peek(entityId: string, key: string): QueueSnapshot | undefined {
    const entry = this.entries.get(entityId);
    return entry && entry.key === key ? { key: entry.key, status: entry.status, queue: entry.queue, at: entry.at } : undefined;
  }

  /**
   * Answer for `entityId` and `key`: a running request for the key, or one younger than
   * `maxAgeMs`, is reused; otherwise `fetch` runs. Rejections reach every caller.
   */
  load(
    entityId: string,
    key: string,
    fetch: () => Promise<QueueInfo | undefined>,
    maxAgeMs = Number.POSITIVE_INFINITY,
  ): Promise<QueueInfo | undefined> {
    const current = this.entries.get(entityId);
    const now = this.now();
    if (current && current.key === key && maxAgeMs > 0 && (current.status === "loading" || now - current.at < maxAgeMs)) {
      return current.promise;
    }
    // Refresh of the same medium: keep showing the last answer until the new one arrives.
    const keep = current && current.key === key && current.status === "ready";
    const entry: Entry = {
      key,
      status: keep ? "ready" : "loading",
      queue: keep ? current.queue : undefined,
      at: now,
      promise: Promise.resolve(undefined),
    };
    entry.promise = fetch().then(
      (queue) => {
        if (this.entries.get(entityId) === entry) {
          entry.status = "ready";
          entry.queue = queue;
        }
        return queue;
      },
      (err: unknown) => {
        if (this.entries.get(entityId) === entry) {
          entry.status = "error";
          entry.queue = undefined;
        }
        throw err;
      },
    );
    this.entries.set(entityId, entry);
    return entry.promise;
  }

  /** Forgets one player (or all). */
  clear(entityId?: string): void {
    if (entityId === undefined) this.entries.clear();
    else this.entries.delete(entityId);
  }
}
