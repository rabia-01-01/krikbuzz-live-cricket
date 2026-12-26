"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { apiFetch, ApiClientError, getStoredUser } from "@/lib/api";
import type { ChatMessage } from "@/lib/types";

export function ChatPanel({
  matchId,
  messages,
  isOffline = false
}: {
  matchId: string;
  messages: ChatMessage[];
  isOffline?: boolean;
}) {
  const user = getStoredUser();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError(null);
    try {
      await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: "POST",
        body: JSON.stringify({ text: trimmed })
      });
      setText("");
      requestAnimationFrame(() => {
        if (listRef.current) {
          listRef.current.scrollTop = listRef.current.scrollHeight;
        }
      });
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to send message right now."
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col rounded-xl border border-stadium-border bg-stadium-card">
      <div className="flex items-center justify-between border-b border-stadium-border px-4 py-2.5">
        <h2 className="text-sm font-bold text-white">Match Chat</h2>
        <button
          type="button"
          onClick={() => {
            if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
          }}
          className="text-xs text-emerald-400 hover:underline focus:outline-none focus:ring-2 focus:ring-emerald-400 rounded px-1"
        >
          Jump to latest
        </button>
      </div>

      <div ref={listRef} className="max-h-80 space-y-2.5 overflow-y-auto p-4 text-sm">
        {messages.length === 0 ? (
          <p className="text-center text-xs text-slate-400">
            No messages yet. Say hello to fellow fans!
          </p>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="rounded-lg bg-stadium-surface px-3 py-2">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-semibold text-emerald-300">{msg.userName}</span>
                <span className="text-slate-500">
                  {new Date(msg.createdAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit"
                  })}
                </span>
              </div>
              <p className="mt-0.5 break-words text-slate-100">{msg.text}</p>
            </div>
          ))
        )}
      </div>

      <div className="border-t border-stadium-border p-3">
        {!user ? (
          <p className="text-xs text-slate-400">
            <Link href={`/login?next=/match/${matchId}`} className="font-semibold text-emerald-400 underline">
              Log in
            </Link>{" "}
            to join the live match chat.
          </p>
        ) : (
          <form onSubmit={handleSend} className="flex gap-2">
            <label htmlFor="chat-input" className="sr-only">
              Chat message
            </label>
            <input
              id="chat-input"
              type="text"
              value={text}
              disabled={isOffline}
              onChange={(e) => setText(e.target.value)}
              maxLength={400}
              placeholder={
                isOffline
                  ? "Offline — reconnect to chat"
                  : "Cheer for your team… (max 5 msgs / 10s)"
              }
              className="min-w-0 flex-1 rounded-lg border border-stadium-border bg-stadium-surface px-3 py-2 text-sm text-white placeholder:text-slate-500 disabled:opacity-50 focus:border-emerald-400 focus:outline-none focus:ring-1 focus:ring-emerald-400"
            />
            <button
              type="submit"
              disabled={sending || isOffline || !text.trim()}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
            >
              Send
            </button>
          </form>
        )}
        {error && (
          <p role="alert" className="mt-2 text-xs font-medium text-red-300">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
