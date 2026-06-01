# Deploying Navi FormatiQ

Backend → **Render** · Frontend → **Vercel**. Both deploy from the same Git repo.

> Prerequisite: push this repo to GitHub/GitLab. Render and Vercel deploy from the remote, not your local disk.

---

## 1. Backend on Render

Uses `render.yaml` (repo root) as a Blueprint.

1. Render Dashboard → **New → Blueprint** → connect this repo. Render reads `render.yaml` and creates the `navi-formatiq-api` web service (root dir `backend`).
2. Set the secret env vars (marked `sync: false`) in the service's **Environment** tab:
   - `NEON_DATABASE_URL` — your Neon Postgres connection string. *If omitted, the app falls back to an ephemeral SQLite file that resets on every deploy — fine for a demo, not for real data.*
   - `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_KEY`, `AZURE_OPENAI_DEPLOYMENT`, `AZURE_OPENAI_EMBEDDING_DEPLOYMENT`
   - `AZURE_DI_ENDPOINT`, `AZURE_DI_KEY`
   - `QDRANT_URL`, `QDRANT_API_KEY`
   - `R2_ACCOUNT_ID`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (optional — without these it stores artifacts on local disk, which is wiped on redeploy)
   - `CORS_ORIGINS` — set **after** step 2 to your Vercel URL (e.g. `https://your-app.vercel.app`). Use `*` temporarily if you just want it working.
3. Deploy. Confirm it's live at `https://navi-formatiq-api.onrender.com/healthz`.
4. Copy that base URL — you need it for Vercel.

Build: `pip install -r requirements.txt` · Start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT` · Health: `/healthz`.

> Note: the free Render plan sleeps after inactivity (~50s cold start). `render.yaml` uses `starter`; switch to `free` to avoid charges while testing.

---

## 2. Frontend on Vercel

Uses `frontend/vercel.json`.

1. Vercel → **Add New → Project** → import this repo.
2. Set **Root Directory** to `frontend`.
3. Framework auto-detects as Vite (build `npm run build`, output `dist`).
4. Add an environment variable:
   - `VITE_API_BASE` = your Render backend origin from step 1.4 (e.g. `https://navi-formatiq-api.onrender.com`, **no trailing slash**).
5. Deploy. Then go back to Render and set `CORS_ORIGINS` to the Vercel URL and redeploy the backend.

---

## How the two connect

The frontend calls `${VITE_API_BASE}/api/v1/...`. In local dev `VITE_API_BASE` is empty and Vite proxies `/api` to `localhost:8000`. In production the browser calls Render directly, so the backend's CORS must allow the Vercel origin (`CORS_ORIGINS`).

## Local dev (unchanged)

```bash
# backend
cd backend && python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# frontend
cd frontend && npm install && npm run dev   # http://localhost:5173
```

## Files added for deployment
- `render.yaml` — Render Blueprint for the backend
- `frontend/vercel.json` — Vercel build + SPA routing config
- `frontend/.env.example` — documents `VITE_API_BASE`
- `frontend/src/vite-env.d.ts` — TS types for `import.meta.env`

## Bug fixed
`frontend/src/lib/api.ts` was truncated mid-function (missing the end of `listGuidelines` and all of `getGuideline`), which broke the TypeScript build. Restored from the last commit and made the API base configurable.
