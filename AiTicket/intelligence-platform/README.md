# AiTicket Organizational Intelligence Platform

Third app under `AiTicket/` — separate **Next.js** front + **FastAPI** back.  
Leaves existing `.NET AiTicket.Api` unchanged. Didban is **read-only**; Plan/Act lives in the app DB.

## Quick start

### Backend (port 8090)

```bash
cd intelligence-platform/backend
# optional: copy .env.example → .env and set DIDBAN_CONNECTION_STRING
../.tools/python312/python.exe -m pip install -r requirements.txt
../.tools/python312/python.exe -m uvicorn app.main:app --reload --port 8090
```

Without `DIDBAN_CONNECTION_STRING`, API runs in **mock** mode with stable demo aggregates.

Optional free LLM (OpenAI-compatible, e.g. Groq / OpenRouter free model):

```env
LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_API_KEY=...
LLM_MODEL=llama-3.1-8b-instant
```

### Frontend (port 3010)

```bash
cd intelligence-platform/frontend
npm install
npm run dev
```

Open http://localhost:3010 — KPI cards → investigation (contribution + narrative) → save Act.

## Docs

- `docs/00-architecture-mvp.md` — decisions, MVP KPIs, swap points

## MVP KPIs

A1, A2, A2s, D1c, D1x, N1 from `docs/04-kpi-dictionary.md` / `docs/16-decision-kpi-priority.md`.
