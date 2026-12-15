# SignalDesk AI — Frontend

React + Tailwind CSS + Recharts + Axios web application for SignalDesk AI.

## Setup & Installation

```bash
cd frontend
npm install
cp .env.example .env
```

By default, `VITE_API_BASE_URL` is empty and Vite proxies `/api` and `/health` requests to `http://127.0.0.1:8000`. To target a different backend URL directly (using CORS), set `VITE_API_BASE_URL` in `frontend/.env`.

## Scripts

- `npm run dev` — Start Vite dev server on `http://localhost:5173`
- `npm run build` — Production build into `dist/`
- `npm run preview` — Preview the production build locally
- `npm test` — Run Vitest component tests
