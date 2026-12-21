# Krikbuzz Live — API & WebSocket Contract

All errors follow:
```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human readable message."
  }
}
```

## REST Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | Creates `fan` user, returns `{ token, user }` |
| `POST` | `/api/auth/login` | Public | Returns `{ token, user }` |
| `GET` | `/api/auth/me` | Bearer | Current authenticated user |
| `GET` | `/api/matches` | Public | Lists matches including `demo` |
| `GET` | `/api/matches/:id` | Public | Detailed match summary |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | All balls with `seq > since`, ascending |
| `POST` | `/api/matches/:id/predictions` | Fan/Admin | Submit prediction (`0-5`, `6-10`, `11+`). `409` if over started or duplicate |
| `GET` | `/api/matches/:id/predictions/me` | Fan/Admin | Current user's prediction history |
| `GET` | `/api/matches/:id/leaderboard` | Optional | Ranked totals (`leaderboard` + `me`, no emails exposed) |
| `GET` | `/api/matches/:id/chat` | Public | Recent approved chat messages |
| `POST` | `/api/matches/:id/chat` | Fan/Admin | Moderated chat (`429` over 5/10s, `422` if abusive) |
| `POST` | `/api/matches/:id/ask` | Fan/Admin | Database-grounded Q&A |
| `POST` | `/api/matches/:id/simulate` | **Admin only** | Emit `{ "count": 1 }` deliveries through atomic pipeline (`403` for fan) |
| `GET` | `/api/admin/status` | **Admin only** | DB, Redis, AI, active WS count, simulator status |
| `POST` | `/api/admin/simulator/pause` | **Admin only** | Pause embedded simulator |
| `POST` | `/api/admin/simulator/resume` | **Admin only** | Resume embedded simulator |

## WebSocket Endpoint

Connect to `/ws?matchId=<id>&since=<seq>`.

Event envelope types:
- `ball` — `{ type: "ball", matchId, seq, emittedAt, ball: { ... } }`
- `commentary` — `{ type: "commentary", matchId, seq, ballId, commentary }`
- `chat` — `{ type: "chat", matchId, message }`
- `prediction_update` — `{ type: "prediction_update", matchId, innings, over, totalRuns, winningBucket, settledCount }`
- `leaderboard_update` — `{ type: "leaderboard_update", matchId, leaderboard }`
- `match_status` — `{ type: "match_status", matchId, status, currentInnings, target, summary }`
- `error` — `{ type: "error", code, message }`
