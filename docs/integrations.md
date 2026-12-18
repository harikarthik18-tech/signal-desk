# SignalDesk connectors and integrations

There are two kinds:

1. **Per-project connectors**: optional, set by each founder inside the app (welcome chat or **Connectors**). No `.env` changes needed.
2. **Server-wide data sources**: used by the research pipeline for every project, configured once in `.env`. All run on free plans.

Human checkpoint: learning connectors are **read-only**; delivery connectors only ever send a report the founder **approved**. Nothing is posted, sent or edited without a click.

---

## 1. Per-project connectors (in the app)

| Connector | What the founder pastes | Reads | Never |
|---|---|---|---|
| Website | Site URL | Public pages (home, pricing, about) | Logs in or changes the site |
| Notion | Integration token (+ optional page link) | Pages shared with that integration | Edits, deletes or creates pages |
| Google Drive / Docs | Link to one file shared as "Anyone with the link can view" | That one file | Sees the rest of Drive, edits the file |
| Google Sheets | Link to one sheet shared as "Anyone with the link can view" | That one sheet | Edits the sheet |
| Slack | Incoming-webhook URL | Nothing (post only) | Posts anything not approved |
| Telegram | Bot token (from @BotFather) + chat ID | Nothing (send only) | Sends anything not approved |
| LinkedIn page | Public company page link | The public page | Posts or messages |
| Product Hunt page | Public product link | The public page | Comments or upvotes |

- Secrets (Notion token, Slack webhook, Telegram bot token) are **encrypted at rest** with Fernet and never returned to the browser; the UI shows only `••••` + the last 4 characters. Set `CONNECTOR_ENCRYPTION_KEY` in production (see `.env.example`); without it a key is derived from `JWT_SECRET_KEY`.
- Disconnecting deletes the stored credentials.
- API: `GET /api/projects/{id}/connectors`, `POST /api/projects/{id}/connectors/{type}/connect`, `PATCH /api/projects/{id}/connectors/{type}`, `DELETE /api/projects/{id}/connectors/{type}`.

### Getting the values
- **Notion token**: notion.so/my-integrations → *New integration* (read content only) → copy the secret. Then open the page in Notion → *⋯ → Connections* → add the integration.
- **Google file link**: in Drive, *Share → General access → Anyone with the link (Viewer)* → *Copy link*.
- **Slack webhook**: api.slack.com/apps → *Create app* → *Incoming Webhooks* → *Add New Webhook to Workspace* → copy the URL.
- **Telegram**: talk to **@BotFather** → `/newbot` → copy the token. Send your bot a message, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `chat.id`.

---

## 2. Server-wide data sources (`.env`)

| Source | Variables | Cost |
|---|---|---|
| LLM (Groq, open-weight models) | `GROQ_API_KEY` | Free tier |
| Web search (Tavily) | `TAVILY_API_KEY` | Free tier (1,000 credits/month) |
| Page reading (Jina Reader) | `JINA_READER_ENABLED=true` (key optional: `JINA_API_KEY`) | Free |
| Hacker News | `HACKERNEWS_ENABLED=true` | Free |
| Reddit | `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` | Free |
| Product Hunt | `PRODUCTHUNT_TOKEN` | Free |
| Embeddings for Knowledge Hub | `GEMINI_API_KEY` (optional; keyword search otherwise) | Free tier |
| Error monitoring (Sentry) | `SENTRY_DSN` | Free Developer plan |

Restart the backend after changing `.env`. Each source stays off until its values are set, and the app keeps working without it.
