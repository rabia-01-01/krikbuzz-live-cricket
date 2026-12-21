"use client";

import { useEffect, useState } from "react";
import { apiFetch, ApiClientError, getStoredUser } from "@/lib/api";

interface AdminStatus {
  services: { database: string; redis: string; ai: string };
  realtime: { activeConnections: number };
  simulator: {
    embedded: boolean;
    running: boolean;
    isLeader: boolean;
    intervalMs: number;
    demoLastSeq: number;
    demoStatus: string;
    demoInnings: number;
  };
}

export default function AdminPage() {
  const user = getStoredUser();
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadStatus = async () => {
    try {
      setError(null);
      const data = await apiFetch<AdminStatus>("/api/admin/status");
      setStatus(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load admin status.");
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const simulateOne = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/matches/demo/simulate", {
        method: "POST",
        body: JSON.stringify({ count: 1 })
      });
      await loadStatus();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Simulation failed.");
    } finally {
      setBusy(false);
    }
  };

  if (!user || user.role !== "admin") {
    return (
      <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-6 text-sm text-amber-200">
        Admin access required. The server enforces role checks on all admin endpoints.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-white">Admin Console</h1>
        <button
          type="button"
          onClick={() => void loadStatus()}
          className="rounded-lg border border-stadium-border px-3 py-1.5 text-xs text-slate-200 hover:bg-stadium-card"
        >
          Refresh status
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {status && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-stadium-border bg-stadium-card p-4 text-sm">
            <h2 className="text-xs font-semibold uppercase text-slate-400">Services</h2>
            <p className="mt-2">Database: <strong className="text-emerald-300">{status.services.database}</strong></p>
            <p className="mt-1">Redis: <strong className="text-sky-300">{status.services.redis}</strong></p>
            <p className="mt-1">AI Provider: <strong className="text-amber-300">{status.services.ai}</strong></p>
          </div>

          <div className="rounded-xl border border-stadium-border bg-stadium-card p-4 text-sm">
            <h2 className="text-xs font-semibold uppercase text-slate-400">Realtime</h2>
            <p className="mt-2 tabular-nums text-2xl font-bold text-white">
              {status.realtime.activeConnections}
            </p>
            <p className="text-xs text-slate-400">Active WebSocket connections</p>
          </div>

          <div className="rounded-xl border border-stadium-border bg-stadium-card p-4 text-sm">
            <h2 className="text-xs font-semibold uppercase text-slate-400">Demo Simulator</h2>
            <p className="mt-2">Last Seq: <strong className="tabular-nums text-emerald-300">{status.simulator.demoLastSeq}</strong></p>
            <p className="mt-1">Interval: <strong>{status.simulator.intervalMs} ms</strong></p>
            <p className="mt-1">Innings: <strong>{status.simulator.demoInnings}</strong> ({status.simulator.demoStatus})</p>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-stadium-border bg-stadium-card p-4">
        <h2 className="text-sm font-bold text-white">Manual Simulation Control</h2>
        <p className="mt-1 text-xs text-slate-400">
          Invokes <code>POST /api/matches/demo/simulate</code> using the same atomic persistence and outbox pipeline.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void simulateOne()}
          className="mt-3 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          {busy ? "Simulating…" : "Emit 1 Delivery Now"}
        </button>
      </div>
    </div>
  );
}
