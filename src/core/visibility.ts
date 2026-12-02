// Tracks whether an element is on screen and the document is visible so hidden players can pause display timers.

type ObserverCtor = new (callback: IntersectionObserverCallback, options?: IntersectionObserverInit) => Pick<
  IntersectionObserver,
  "observe" | "disconnect"
>;

interface DocumentLike {
  readonly visibilityState: DocumentVisibilityState | string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

interface VisibilityDeps {
  /** IntersectionObserver implementation; `null` = none (default: the global one, if any). */
  observer?: ObserverCtor | null;
  document?: DocumentLike;
}

export class VisibilityTracker {
  private readonly onChange: (visible: boolean) => void;
  private readonly Observer: ObserverCtor | undefined;
  private readonly doc: DocumentLike | undefined;
  private observer: Pick<IntersectionObserver, "observe" | "disconnect"> | undefined;
  private intersecting = true;
  private last = true;
  private listening = false;

  private readonly onDocument = (): void => this.emit();

  constructor(onChange: (visible: boolean) => void, deps: VisibilityDeps = {}) {
    this.onChange = onChange;
    this.Observer = deps.observer === null ? undefined : (deps.observer ?? globalThis.IntersectionObserver);
    this.doc = deps.document ?? globalThis.document;
  }

  /** True while the element is on screen and the document is not hidden. */
  get visible(): boolean {
    return this.intersecting && this.doc?.visibilityState !== "hidden";
  }

  /** True while an element is observed. */
  get observing(): boolean {
    return this.observer !== undefined || this.listening;
  }

  /** Starts watching `el` (call in connectedCallback). */
  observe(el: Element): void {
    this.disconnect();
    this.intersecting = true;
    this.last = this.visible;
    if (this.doc) {
      this.doc.addEventListener("visibilitychange", this.onDocument);
      this.listening = true;
    }
    if (this.Observer) {
      this.observer = new this.Observer((entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        this.intersecting = entry.isIntersecting;
        this.emit();
      });
      this.observer.observe(el);
    }
  }

  /** Stops watching (call in disconnectedCallback). No callback afterwards. */
  disconnect(): void {
    this.observer?.disconnect();
    this.observer = undefined;
    if (this.listening) this.doc?.removeEventListener("visibilitychange", this.onDocument);
    this.listening = false;
  }

  private emit(): void {
    const visible = this.visible;
    if (visible === this.last) return;
    this.last = visible;
    this.onChange(visible);
  }
}
