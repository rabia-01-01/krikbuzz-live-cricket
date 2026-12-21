export interface SequencedEvent {
  seq: number;
}

/**
 * Merges replay events with events buffered during replay:
 * - Drops duplicates (seq <= lastSentSeq or already seen)
 * - Returns remaining events sorted strictly ascending by seq
 */
export function mergeAndDedupeEvents<T extends SequencedEvent>(
  lastSentSeq: number,
  buffered: readonly T[]
): T[] {
  const bySeq = new Map<number, T>();
  for (const event of buffered) {
    if (event.seq > lastSentSeq && !bySeq.has(event.seq)) {
      bySeq.set(event.seq, event);
    }
  }
  return Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq);
}

/**
 * Applies a single incoming event to a client cursor.
 * - Duplicate/old: ignored
 * - Next contiguous (seq === lastContiguousSeq + 1, or first event if no baseline): applied
 * - Gap (seq > lastContiguousSeq + 1): gap detected; client must replay without advancing cursor
 */
export function classifySequenceEvent(
  lastContiguousSeq: number,
  incomingSeq: number
): "apply" | "duplicate" | "gap" {
  if (incomingSeq <= lastContiguousSeq) {
    return "duplicate";
  }
  if (incomingSeq === lastContiguousSeq + 1) {
    return "apply";
  }
  return "gap";
}

/**
 * Deterministic mulberry32 PRNG for repeatable simulator tests.
 */
export function createSeededRng(seed: string | number): () => number {
  let state: number;
  if (typeof seed === "number") {
    state = seed >>> 0;
  } else {
    state = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      state ^= seed.charCodeAt(i);
      state = Math.imul(state, 16777619);
    }
    state >>>= 0;
  }

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
