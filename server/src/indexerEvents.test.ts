// Indexer events to SSE tests (M110).
//
// Verifies translation of indexer changes into the shared SSE event types,
// coalescing of bursts, and wiring of a subscription to the debounced bridge.

import { describe, it, expect } from 'vitest';
import {
  IndexerEventBridge,
  startIndexerEventBridge,
  translateIndexerChange,
  type IndexerChange,
  type TranscriptEvent,
} from './services/indexerEvents.js';

describe('Indexer events to SSE (M110)', () => {
  it('translates known indexer changes into typed events', () => {
    expect(
      translateIndexerChange({ type: 'complaint.created', complaintId: 'c-1' }),
    ).toEqual({ type: 'complaint.created', id: 'c-1' });
    expect(
      translateIndexerChange({ type: 'complaint.escalated', complaintId: 'c-2' }),
    ).toEqual({ type: 'complaint.escalated', id: 'c-2' });
  });

  it('ignores unknown change types and empty complaint ids', () => {
    expect(
      translateIndexerChange({ type: 'something.else', complaintId: 'c-1' }),
    ).toBeNull();
    expect(
      translateIndexerChange({ type: 'complaint.created', complaintId: '' }),
    ).toBeNull();
  });

  it('coalesces a burst of duplicate changes into one event', () => {
    const published: TranscriptEvent[] = [];
    const bridge = new IndexerEventBridge((e) => published.push(e), 50);
    bridge.push({ type: 'complaint.supported', complaintId: 'c-1' });
    bridge.push({ type: 'complaint.supported', complaintId: 'c-1' });
    bridge.push({ type: 'complaint.supported', complaintId: 'c-1' });
    expect(bridge.pendingCount).toBe(1);
    bridge.flush();
    expect(published).toEqual([{ type: 'complaint.supported', id: 'c-1' }]);
  });

  it('publishes distinct events', () => {
    const published: TranscriptEvent[] = [];
    const bridge = new IndexerEventBridge((e) => published.push(e));
    bridge.push({ type: 'complaint.created', complaintId: 'c-1' });
    bridge.push({ type: 'complaint.status', complaintId: 'c-1' });
    bridge.push({ type: 'complaint.escalated', complaintId: 'c-2' });
    bridge.flush();
    expect(published).toHaveLength(3);
  });

  it('wires an indexer subscription to the debounced bridge', async () => {
    const published: TranscriptEvent[] = [];
    const handlers: { emit: (change: IndexerChange) => void } = {
      emit: () => {},
    };
    let unsubscribed = false;

    const stop = startIndexerEventBridge({
      subscribe: (handler) => {
        handlers.emit = handler;
        return () => {
          unsubscribed = true;
        };
      },
      publish: (e) => published.push(e),
      debounceMs: 10,
    });

    handlers.emit({ type: 'complaint.created', complaintId: 'c-9' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(published).toEqual([{ type: 'complaint.created', id: 'c-9' }]);

    stop();
    expect(unsubscribed).toBe(true);
  });
});
