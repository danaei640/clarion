export interface StreamCoalescerOptions {
  onFlush: (accumulatedText: string) => void;
  scheduleFrame?: (cb: () => void) => number;
  cancelFrame?: (id: number) => void;
}

/**
 * Battery-efficient stream buffer that coalesces incoming LLM chunks:
 * - While visible: batches high-frequency chunks to at most 1 render per animation frame.
 * - While hidden/backgrounded: accumulates purely in memory with zero rAF ticks,
 *   zero DOM mutations, and zero React re-renders.
 * - On visibility restore or stream completion: flushes the latest text immediately.
 */
export class StreamCoalescer {
  private accumulated = '';
  private lastFlushed = '';
  private visible = true;
  private rafId: number | null = null;
  private readonly onFlush: (text: string) => void;
  private readonly scheduleFrame: (cb: () => void) => number;
  private readonly cancelFrame: (id: number) => void;

  constructor(options: StreamCoalescerOptions) {
    this.onFlush = options.onFlush;
    this.scheduleFrame =
      options.scheduleFrame ??
      ((cb) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : window.setTimeout(cb, 16)));
    this.cancelFrame =
      options.cancelFrame ??
      ((id) => {
        if (typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(id);
        } else {
          window.clearTimeout(id);
        }
      });
  }

  reset(visible: boolean): void {
    this.cancelPendingFrame();
    this.accumulated = '';
    this.lastFlushed = '';
    this.visible = visible;
  }

  push(delta: string): void {
    if (!delta) return;
    this.accumulated += delta;
    if (!this.visible) {
      // Backgrounded: retain in memory with zero UI/GPU work.
      return;
    }
    if (this.rafId === null) {
      this.rafId = this.scheduleFrame(() => {
        this.rafId = null;
        this.flushNow();
      });
    }
  }

  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    if (!visible) {
      this.cancelPendingFrame();
      return;
    }
    if (this.accumulated !== this.lastFlushed) {
      this.cancelPendingFrame();
      this.flushNow();
    }
  }

  finish(): string {
    this.cancelPendingFrame();
    if (this.accumulated !== this.lastFlushed) {
      this.flushNow();
    }
    return this.accumulated;
  }

  dispose(): void {
    this.cancelPendingFrame();
  }

  getText(): string {
    return this.accumulated;
  }

  private flushNow(): void {
    this.lastFlushed = this.accumulated;
    this.onFlush(this.accumulated);
  }

  private cancelPendingFrame(): void {
    if (this.rafId !== null) {
      this.cancelFrame(this.rafId);
      this.rafId = null;
    }
  }
}
