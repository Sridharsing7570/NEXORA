/** Changes not yet sent. Later changes to the same field replace earlier ones. */
export type PendingChanges<T extends object> = Partial<T>;

export type QueueStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

/**
 * Sends changes one request at a time, in order. Changes made while a request is running are
 * merged and sent right after it. A failed request keeps its changes (under anything newer), so
 * the next `flush()` retries them.
 *
 * Plain class, no React, so the ordering rules can be tested directly.
 */
export class SaveQueue<T extends object> {
  private pending: PendingChanges<T> = {};
  private running: Promise<void> | null = null;
  private runAgain = false;

  constructor(
    private readonly send: (changes: PendingChanges<T>) => Promise<void>,
    private readonly onStatus: (status: QueueStatus, error: unknown) => void = () => undefined,
  ) {}

  enqueue(changes: PendingChanges<T>): void {
    this.pending = { ...this.pending, ...changes };
    this.onStatus('pending', null);
  }

  hasPending(): boolean {
    return Object.keys(this.pending).length > 0;
  }

  /** Sends everything pending. Resolves once saved; rejects if a request failed. */
  flush(): Promise<void> {
    if (this.running) {
      // The running loop picks the new changes up when its current request finishes.
      this.runAgain = true;
      return this.running;
    }
    if (!this.hasPending()) {
      return Promise.resolve();
    }

    // Mark the queue busy before any work starts. The loop body runs on a later microtask, so
    // its `finally` can never run before this assignment (which would leave `running` stuck).
    const loop = Promise.resolve().then(() => this.drain());
    this.running = loop.finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async drain(): Promise<void> {
    do {
      this.runAgain = false;
      const batch = this.pending;
      this.pending = {};
      if (Object.keys(batch).length === 0) continue;

      this.onStatus('saving', null);
      try {
        await this.send(batch);
      } catch (error) {
        this.pending = { ...batch, ...this.pending };
        this.onStatus('error', error);
        throw error;
      }
      // Only go again if someone asked for a save meanwhile (the debounce timer, a star tap,
      // leaving the screen). Text typed during the request waits for its own debounce, so
      // nothing is sent while the user is still writing.
    } while (this.runAgain);
    this.onStatus(this.hasPending() ? 'pending' : 'saved', null);
  }
}
