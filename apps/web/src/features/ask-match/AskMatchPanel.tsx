"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, ApiClientError, getStoredUser } from "@/lib/api";

const SUGGESTED = [
  "Who is the top scorer?",
  "How many runs have been scored?",
  "How many wickets have fallen?",
  "What happened in the last ball?",
  "Who will win tomorrow?"
];

interface AskEntry {
  question: string;
  answer: string;
  grounded: boolean;
  source: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function AskMatchPanel({
  matchId,
  isOffline = false
}: {
  matchId: string;
  isOffline?: boolean;
}) {
  const user = getStoredUser();
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AskEntry[]>([]);
  const [listening, setListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [ttsSupported, setTtsSupported] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingIdx(null);
  }, []);

  const stopListening = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore already stopped
      }
      recognitionRef.current = null;
    }
    setListening(false);
  }, []);

  useEffect(() => {
    setSpeechSupported(Boolean(getSpeechRecognitionCtor()));
    setTtsSupported(typeof window !== "undefined" && "speechSynthesis" in window);
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  const speakText = useCallback(
    (text: string, idx: number) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      stopSpeaking();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-US";
      utterance.onend = () => setSpeakingIdx(null);
      utterance.onerror = () => setSpeakingIdx(null);
      setSpeakingIdx(idx);
      window.speechSynthesis.speak(utterance);
    },
    [stopSpeaking]
  );

  const startListening = () => {
    if (isOffline) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError("Voice recognition is not supported in this browser. Type your question instead.");
      return;
    }
    stopSpeaking();
    stopListening();
    setError(null);

    try {
      const recognition = new Ctor();
      recognition.lang = "en-US";
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onresult = (event) => {
        let transcript = "";
        for (let i = 0; i < event.results.length; i++) {
          transcript += event.results[i]?.[0]?.transcript ?? "";
        }
        setQuestion(transcript.trim());
      };

      recognition.onerror = (event) => {
        const msgMap: Record<string, string> = {
          "not-allowed": "Microphone permission was denied. Allow mic access or type your question.",
          "no-speech": "No speech detected. Try speaking closer to the microphone.",
          "audio-capture": "No microphone was found on this device.",
          network: "Speech recognition hit a network error. Please try again."
        };
        setError(msgMap[event.error] ?? "Voice recognition failed. Please type your question.");
        stopListening();
      };

      recognition.onend = () => {
        stopListening();
      };

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();

      // Safety timeout so mic never stays stuck open
      timeoutRef.current = setTimeout(() => {
        stopListening();
      }, 15_000);
    } catch {
      setError("Could not start voice input. Please type your question instead.");
      stopListening();
    }
  };

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || loading || isOffline) return;
    stopListening();
    stopSpeaking();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ answer: string; grounded: boolean; source: string }>(
        `/api/matches/${encodeURIComponent(matchId)}/ask`,
        {
          method: "POST",
          body: JSON.stringify({ question: trimmed })
        }
      );
      setHistory((prev) => [{ question: trimmed, ...res }, ...prev]);
      setQuestion("");
      if (voiceEnabled && ttsSupported) {
        speakText(res.answer, 0);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to answer question."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-stadium-border bg-stadium-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-white">Ask the Match</h2>
          <p className="text-xs text-slate-400">
            Answers are strictly grounded in stored PostgreSQL ball data. Unsupported questions are refused.
          </p>
        </div>
        {ttsSupported && (
          <button
            type="button"
            onClick={() => {
              if (voiceEnabled) stopSpeaking();
              setVoiceEnabled((v) => !v);
            }}
            className={`shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
              voiceEnabled
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-stadium-border bg-stadium-surface text-slate-400"
            }`}
          >
            {voiceEnabled ? "Voice replies: On" : "Voice replies: Off"}
          </button>
        )}
      </div>

      {isOffline && (
        <div
          role="status"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
        >
          Offline mode — reconnect to ask live grounded questions.
        </div>
      )}

      {!user ? (
        <div className="rounded-lg border border-stadium-border bg-stadium-surface p-4 text-sm text-slate-300">
          <Link href={`/login?next=/match/${matchId}`} className="font-semibold text-emerald-400 underline">
            Log in
          </Link>{" "}
          to ask grounded questions about this match.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED.map((q) => (
              <button
                key={q}
                type="button"
                disabled={isOffline}
                onClick={() => void submitQuestion(q)}
                className="rounded-full border border-stadium-border bg-stadium-surface px-3 py-1 text-xs text-slate-200 hover:border-emerald-400 hover:text-emerald-300 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion(question);
            }}
            className="flex flex-wrap gap-2 sm:flex-nowrap"
          >
            <label htmlFor="ask-input" className="sr-only">
              Ask a question about the match
            </label>
            <input
              id="ask-input"
              type="text"
              value={question}
              disabled={isOffline}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                listening
                  ? "Listening… speak your cricket question"
                  : "Ask about score, wickets, top scorer, or last ball…"
              }
              className="min-w-0 flex-1 rounded-lg border border-stadium-border bg-stadium-surface px-3 py-2 text-sm text-white placeholder:text-slate-500 disabled:opacity-50 focus:border-emerald-400 focus:outline-none focus:ring-1 focus:ring-emerald-400"
            />
            {speechSupported && (
              <button
                type="button"
                disabled={isOffline}
                aria-label={listening ? "Stop voice input" : "Start voice input"}
                aria-pressed={listening}
                onClick={listening ? stopListening : startListening}
                className={`shrink-0 rounded-lg border px-3 py-2 text-sm font-semibold transition disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
                  listening
                    ? "animate-pulse border-red-400 bg-red-500/20 text-red-200"
                    : "border-stadium-border bg-stadium-surface text-emerald-300 hover:border-emerald-400"
                }`}
              >
                {listening ? "Stop mic" : "Mic"}
              </button>
            )}
            <button
              type="submit"
              disabled={loading || isOffline || question.trim().length < 2}
              className="shrink-0 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
            >
              {loading ? "Asking…" : "Ask"}
            </button>
          </form>
        </>
      )}

      {error && (
        <p role="alert" className="text-xs font-medium text-red-300">
          {error}
        </p>
      )}

      {history.length > 0 && (
        <div className="space-y-2.5">
          {history.map((item, idx) => (
            <div key={idx} className="rounded-lg border border-stadium-border/70 bg-stadium-surface p-3 text-sm">
              <p className="text-xs font-semibold text-slate-400">Q: {item.question}</p>
              <p className="mt-1 text-slate-100">{item.answer}</p>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    item.grounded
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-amber-500/15 text-amber-300"
                  }`}
                >
                  {item.grounded ? `Grounded · ${item.source}` : "Refused · Not in match data"}
                </span>
                {ttsSupported && (
                  <div className="flex items-center gap-1.5 text-xs">
                    {speakingIdx === idx ? (
                      <button
                        type="button"
                        onClick={stopSpeaking}
                        className="rounded border border-red-500/40 bg-red-500/15 px-2 py-0.5 font-medium text-red-200 hover:bg-red-500/25 focus:outline-none focus:ring-2 focus:ring-red-400"
                      >
                        Stop
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => speakText(item.answer, idx)}
                        className="rounded border border-stadium-border bg-stadium-card px-2 py-0.5 font-medium text-emerald-300 hover:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      >
                        {idx === 0 ? "Replay" : "Play"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
