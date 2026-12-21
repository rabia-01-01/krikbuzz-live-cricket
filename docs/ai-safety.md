# Krikbuzz Live — AI Safety & Grounding

```mermaid
flowchart TD
  Q["Fan Question"] --> Intent["Stage 1: Intent Classification"]
  Intent -->|Unsupported| Refuse["Refusal: not in match data"]
  Intent -->|Supported| PG["Parameterized PostgreSQL Query"]
  PG --> Facts["Structured Fact Object + Deterministic Template"]
  Facts --> Composer["Stage 2: AI Composer (if enabled & key set)"]
  Composer --> Validator["Numeric Validator vs Retrieved Facts"]
  Validator -->|Valid| ReturnAI["Grounded Answer"]
  Validator -->|Mismatch / Timeout| ReturnDet["Deterministic DB Template"]
```

## 1. Ball-by-Ball Commentary
- Strictly passes **only** that delivery's fields (`innings`, `over`, `ballInOver`, `runsBatter`, `runsExtras`, `totalRuns`, `extraType`, `isLegal`, `isWicket`, `wicketType`).
- Never passes match history, future deliveries, or fan chat.
- Runs asynchronously via `ai_jobs` so AI latency never blocks ball delivery.
- Degrades gracefully to a deterministic single-ball line when no key is configured or on timeout.

## 2. Ask the Match (Grounded Q&A)
- Never grants the LLM SQL or unrestricted DB access.
- Exact numeric questions (`team_total`, `wickets`, `current_over`) always return deterministic database templates.
- Any LLM-composed answer is checked by `validateNumbersAgainstFacts` so fabricated numbers are rejected.
- Unsupported questions return: `"I can't answer that from the match data currently available."`

## 3. Chat Moderation
- Deterministic abuse/threat/hate/spam checks run **first**.
- Obvious abuse is always blocked with HTTP `422` and is **never** broadcast or stored as approved.
- Fan messages are treated strictly as untrusted data inside the AI moderation prompt.
