/**
 * Krikbuzz Live — Repeatable 50-Client WebSocket Replay & Latency Load Test
 *
 * Counts *new live deliveries* (after connecting with `since=latestSeq`)
 * so existing historical balls never prematurely satisfy MIN_BALLS.
 */
import WebSocket from "ws";

const WS_BASE = process.env.WS_URL || "ws://localhost:4000";
const HTTP_BASE = process.env.HTTP_URL || WS_BASE.replace(/^ws/, "http");
const MATCH_ID = process.env.MATCH_ID || "demo";
const CLIENT_COUNT = Number(process.env.CLIENTS || 50);
const MIN_NEW_BALLS = Number(process.env.MIN_BALLS || 20);
const MAX_LATENCY_MS = Number(process.env.MAX_LATENCY_MS || 1000);
const TIMEOUT_MS = Number(process.env.LOAD_TIMEOUT_MS || 90_000);

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function fetchCurrentSeq() {
  const res = await fetch(`${HTTP_BASE}/api/matches/${encodeURIComponent(MATCH_ID)}`);
  if (!res.ok) throw new Error(`Failed to fetch match summary: HTTP ${res.status}`);
  const data = await res.json();
  return Number(data?.match?.lastSeq ?? 0);
}

async function main() {
  const startSeq = await fetchCurrentSeq();
  console.log(
    `Starting load test: ${CLIENT_COUNT} clients -> ${WS_BASE}/ws?matchId=${MATCH_ID}&since=${startSeq} (waiting for ${MIN_NEW_BALLS} new live balls)`
  );

  const clients = [];
  const latencies = [];
  const seqsByClient = Array.from({ length: CLIENT_COUNT }, () => new Set());
  let duplicateCount = 0;
  let maxNewSeen = 0;

  await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => {
      reject(new Error(`Timed out after ${TIMEOUT_MS}ms (max new balls observed: ${maxNewSeen}/${MIN_NEW_BALLS})`));
    }, TIMEOUT_MS);

    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      for (const ws of clients) {
        try { ws.close(); } catch { /* ignore */ }
      }
      if (err) reject(err);
      else resolve();
    };

    for (let i = 0; i < CLIENT_COUNT; i += 1) {
      const ws = new WebSocket(`${WS_BASE}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${startSeq}`);
      clients.push(ws);

      ws.on("message", (raw) => {
        const now = Date.now();
        let msg;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (msg.type !== "ball" || typeof msg.seq !== "number") return;
        if (msg.seq <= startSeq) return;

        if (seqsByClient[i].has(msg.seq)) {
          duplicateCount += 1;
          return;
        }
        seqsByClient[i].add(msg.seq);

        if (msg.emittedAt) {
          const emitted = Date.parse(msg.emittedAt);
          if (!Number.isNaN(emitted)) {
            latencies.push(Math.max(0, now - emitted));
          }
        }
        if (seqsByClient[i].size > maxNewSeen) {
          maxNewSeen = seqsByClient[i].size;
        }

        if (seqsByClient.every((set) => set.size >= MIN_NEW_BALLS)) {
          finish(null);
        }
      });

      ws.on("error", (err) => {
        finish(new Error(`Client #${i} WebSocket error: ${err.message}`));
      });
    }
  });

  let gapFailures = 0;
  for (let i = 0; i < CLIENT_COUNT; i += 1) {
    const sorted = Array.from(seqsByClient[i]).sort((a, b) => a - b);
    if (sorted[0] !== startSeq + 1) {
      console.error(`Client #${i} missed start ball: expected ${startSeq + 1}, got ${sorted[0]}`);
      gapFailures += 1;
      continue;
    }
    for (let j = 1; j < sorted.length; j += 1) {
      if (sorted[j] !== sorted[j - 1] + 1) {
        console.error(`Client #${i} sequence gap: ${sorted[j - 1]} -> ${sorted[j]}`);
        gapFailures += 1;
        break;
      }
    }
  }

  latencies.sort((a, b) => a - b);
  const p50 = percentile(latencies, 50);
  const p95 = percentile(latencies, 95);
  const max = latencies.length > 0 ? latencies[latencies.length - 1] : 0;

  console.log("Load Test Summary:");
  console.log(`  Clients: ${CLIENT_COUNT}`);
  console.log(`  New live balls per client: >= ${MIN_NEW_BALLS} (startSeq=${startSeq})`);
  console.log(`  Gap failures: ${gapFailures}`);
  console.log(`  Duplicates: ${duplicateCount}`);
  console.log(`  Latency samples: ${latencies.length}`);
  console.log(`  p50: ${p50} ms | p95: ${p95} ms | max: ${max} ms`);

  if (gapFailures > 0 || duplicateCount > 0) {
    process.exit(1);
  }
  if (latencies.length > 0 && max > MAX_LATENCY_MS) {
    console.error(`FAILED: max latency ${max}ms exceeded target ${MAX_LATENCY_MS}ms`);
    process.exit(1);
  }
  console.log("PASSED: All clients received contiguous new live deliveries within target latency.");
}

main().catch((err) => {
  console.error("Load test failed:", err.message);
  process.exit(1);
});
