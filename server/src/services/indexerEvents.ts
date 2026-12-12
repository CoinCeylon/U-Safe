// Indexer events to SSE (M110).
//
// Subscribes to Midnight contract state changes through the indexer and
// translates them into the same id/type-only events the mock ledger publishes
// (`complaint.created`, `complaint.supported`, `complaint.status`,
// `complaint.escalated`). Bursts of changes are debounced/coalesced so a flurry
// of indexer updates for one complaint produces a single SSE event per
// (type, id).
//
// The actual indexer subscription (WebSocket/HTTP) needs a live testnet; this
// module is backend-agnostic so the translation and debouncing are unit-tested
// without a chain.

export type ChainEventType =
  | 'complaint.created'
  | 'complaint.supported'
  | 'complaint.status'
  | 'complaint.escalated';

export interface TranscriptEvent {
  type: ChainEventType;
  id: string;
}

export interface IndexerChange {
  // The raw change type as reported by the indexer.
  type: string;
  // The complaint id the change refers to.
  complaintId: string;
}

const CHAIN_EVENT_TYPES: readonly ChainEventType[] = [
  'complaint.created',
  'complaint.supported',
  'complaint.status',
  'complaint.escalated',
];

const isChainEventType = (value: string): value is ChainEventType =>
  (CHAIN_EVENT_TYPES as readonly string[]).includes(value);

/**
 * Translates one raw indexer change into a typed SSE event, or returns null
 * when the change is not a recognised complaint event.
 */
export function translateIndexerChange(
  change: IndexerChange,
): TranscriptEvent | null {
  if (!isChainEventType(change.type)) {
    return null;
  }
  if (typeof change.complaintId !== 'string' || change.complaintId.length === 0) {
    return null;
  }
  return { type: change.type, id: change.complaintId };
}

/**
 * Debounces indexer changes within a window and publishes each distinct
 * (type, id) event once. Duplicate changes for the same complaint within the
 * window are coalesced.
 */
export class IndexerEventBridge {
  private readonly pending = new Map<string, TranscriptEvent>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly publish: (event: TranscriptEvent) => void,
    private readonly debounceMs = 250,
  ) {}

  push(change: IndexerChange): void {
    const event = translateIndexerChange(change);
    if (event === null) {
      return;
    }
    this.pending.set(`${event.type}|${event.id}`, event);
    if (this.timer === null) {
      this.timer = setTimeout(() => {
        this.flush();
      }, this.debounceMs);
    }
  }

  /** Publishes every buffered event immediately and clears the buffer. */
  flush(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const events = [...this.pending.values()];
    this.pending.clear();
    for (const event of events) {
      this.publish(event);
    }
  }

  /** Number of buffered events (for tests/diagnostics). */
  get pendingCount(): number {
    return this.pending.size;
  }
}

export interface StartIndexerBridgeOptions {
  /** Registers a change handler and returns an unsubscribe function. */
  subscribe: (handler: (change: IndexerChange) => void) => () => void;
  publish: (event: TranscriptEvent) => void;
  debounceMs?: number;
}

/**
 * Wires an indexer subscription to the debounced SSE bridge. Returns an
 * unsubscribe function.
 */
export function startIndexerEventBridge(
  options: StartIndexerBridgeOptions,
): () => void {
  const bridge = new IndexerEventBridge(options.publish, options.debounceMs);
  return options.subscribe((change) => bridge.push(change));
}
