# Krikbuzz Live — Secrets & Environment Variable Management

## 1. Security Rules

- **Server-side only:** `JWT_SECRET`, `JWT_PREVIOUS_SECRET`, `DATABASE_URL`, `REDIS_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `AI_API_KEY`, and `AI_API_KEY_FALLBACK` live **only** in the backend `.env` or secret manager.
- **Public web variables:** Only `NEXT_PUBLIC_API_BASE_URL` and `NEXT_PUBLIC_WS_BASE_URL` may use the `NEXT_PUBLIC_` prefix. Never expose provider keys or database credentials to `apps/web`.
- **Git hygiene:** `.gitignore` blocks `.env` and `.env.*` while keeping `.env.example` tracked.
- **Log redaction:** `apps/api/src/config/logger.ts` automatically masks sensitive keys (`secret`, `password`, `token`, `authorization`, `apiKey`, `database_url`, `redis_url`) and credential patterns in logs.

## 2. Generating a Strong `JWT_SECRET`

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Store the output in `.env` as `JWT_SECRET=...`. Production startup **fails** if `JWT_SECRET` is missing, shorter than 32 characters, or uses a placeholder value.

## 3. Obtaining Third-Party AI Provider Keys

Set `AI_PROVIDER` to `gemini`, `groq`, `openrouter`, or `none`, then set `AI_API_KEY`:

| Provider | Where to Create a Key | Default Model |
| --- | --- | --- |
| `gemini` | https://aistudio.google.com/app/apikey | `gemini-2.0-flash` |
| `groq` | https://console.groq.com/keys | `llama-3.1-8b-instant` |
| `openrouter` | https://openrouter.ai/keys | `meta-llama/llama-3.1-8b-instruct` |

If `AI_API_KEY` is blank or `AI_PROVIDER=none`, Krikbuzz Live automatically runs in **deterministic fallback mode** — live scoring, WebSocket replay, predictions, and chat moderation remain operational.

## 4. Zero-Downtime Key Rotation

### Rotating `JWT_SECRET`
1. Move the current `JWT_SECRET` value into `JWT_PREVIOUS_SECRET`.
2. Generate a new `JWT_SECRET` and deploy/restart `apps/api`.
3. New logins receive tokens signed with the new `JWT_SECRET`, while existing tokens signed with `JWT_PREVIOUS_SECRET` stay valid until they expire.
4. After `JWT_EXPIRES_IN` (e.g. `1d`), clear `JWT_PREVIOUS_SECRET`.

### Rotating `AI_API_KEY`
1. Put the newly created provider key in `AI_API_KEY`.
2. Keep the outgoing key in `AI_API_KEY_FALLBACK` (automatically retried on HTTP `401`, `403`, or `429`).
3. Verify live AI traffic succeeds, then revoke the old key in the provider dashboard and clear `AI_API_KEY_FALLBACK`.

## 5. Switching Providers

Update `AI_PROVIDER`, `AI_API_KEY`, and optionally `AI_MODEL` in `.env`, then restart `apps/api` and `apps/worker`. No code changes are required.
