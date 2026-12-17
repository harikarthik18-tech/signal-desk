# SignalDesk integrations

Every integration is **off until its values are in `.env`**, and every one runs on a free plan.
After changing `.env`, restart the backend. You can check what is on in the app under
**Preferences → Integrations**.

Human checkpoint: integrations only *notify*, *draft* or *export what you approved*.
Nothing is sent to a customer, posted publicly or saved to memory without your click.

| Integration | What you need | Cost |
|---|---|---|
| Telegram approvals | Bot token | Free |
| Slack alerts | Incoming webhook URL | Free |
| Meeting notes (Whisper) | `GROQ_API_KEY` (you already have it) | Free tier |
| Jina Reader | Nothing (key optional) | Free tier |
| Hacker News | Nothing | Free |
| Reddit | Client ID + secret | Free |
| Product Hunt | Developer token | Free |
| Notion export | Integration secret + database ID | Free |
| Google Sheets / Calendar | Service-account JSON key + sheet ID / calendar ID | Free |
| Gmail drafts | Nothing (opens a Gmail draft in your browser) | Free |
| Langfuse | Public + secret key | Free Hobby plan |
| Sentry | DSN (backend and frontend) | Free Developer plan |
| Browser extension | Nothing | Free |
| MCP server | Your SignalDesk email + password | Free |

---

## 1. Telegram approvals
1. In Telegram, open **@BotFather** and send `/newbot`.
2. Choose a name, then a username ending in `bot` (for example `signaldesk_yourname_bot`).
3. Copy the token BotFather sends and add it to `.env`:
   ```
   TELEGRAM_BOT_TOKEN=123456789:AA...
   ```
4. Start the notifier worker next to the API (it long-polls Telegram, so no public URL is needed):
   ```
   cd backend
   .venv\Scripts\python -m app.workers.notifier
   ```
5. In SignalDesk open **Integrations → Connect Telegram**, open the bot link and press **Start**.
   New findings now arrive with **Approve** and **Reject** buttons. Use **Edit** in the app.

## 2. Slack alerts
1. Go to https://api.slack.com/apps → **Create New App** → **From scratch**.
2. **Incoming Webhooks** → turn it on → **Add New Webhook to Workspace** → pick a channel.
3. Copy the URL into `.env` as `SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...`
4. The same notifier worker (step 1.4) posts new findings. Slack messages link to the
   Review Center; Slack buttons would need a public HTTPS address, so decisions happen in
   the app or Telegram.

## 3. Meeting notes (Groq Whisper)
Uses your existing `GROQ_API_KEY`. Open **Main → Meeting Notes**, upload a recording
(up to 25 MB on the free tier) or paste a transcript. You choose which facts are saved.

## 4. Jina Reader
Works with no setup. For a higher rate limit, get a free key at https://jina.ai/reader
and set `JINA_API_KEY`. Set `JINA_READER_ENABLED=false` to turn it off.

## 5. Customer discovery sources
- **Hacker News:** on by default, no key.
- **Reddit:** go to https://www.reddit.com/prefs/apps → **create another app** → choose
  **script**, redirect URI `http://localhost:8080` → create. The ID under the app name is
  `REDDIT_CLIENT_ID`; the **secret** is `REDDIT_CLIENT_SECRET`.
- **Product Hunt:** sign in at https://www.producthunt.com, open
  https://api.producthunt.com/v2/oauth/applications → **Add an application** (any redirect
  URL, e.g. `http://localhost`) → **Create Token** (developer token) → `PRODUCTHUNT_TOKEN`.
  It lists launches in your profile's industry topic.

Use it in **Customer Insights → Find real customer conversations**, or just ask
Ask SignalDesk about your customers' problems.

## 6. Notion export
1. Go to https://www.notion.so/profile/integrations → **New integration** → type **Internal**
   → save → copy the **Internal Integration Secret** → `NOTION_TOKEN`.
2. In Notion create a **database** (full-page table), open it, click **•••** → **Connections**
   → add your integration.
3. Copy the database ID from its URL: `notion.so/<workspace>/<DATABASE_ID>?v=...`
   (32 characters) → `NOTION_DATABASE_ID`.
Approved drafts and meeting notes now show **Export to Notion**.

## 7. Google Sheets and Calendar (service account)
1. https://console.cloud.google.com → create a project.
2. **APIs & Services → Library** → enable **Google Sheets API** and **Google Calendar API**.
3. **IAM & Admin → Service Accounts → Create service account** (no roles needed) →
   open it → **Keys → Add key → JSON**. Save the file as
   `secrets/google-service-account.json` (this folder is git-ignored) and set
   `GOOGLE_SERVICE_ACCOUNT_FILE=secrets/google-service-account.json`.
4. **Sheets:** create a Google Sheet, **Share** it with the service account email
   (shown on the Integrations page) as **Editor**. Copy the ID from
   `docs.google.com/spreadsheets/d/<ID>/edit` → `GOOGLE_SHEETS_SPREADSHEET_ID`.
5. **Calendar:** in Google Calendar → **Settings** → your calendar → **Share with specific
   people** → add the service account email with **See all event details**. Copy the
   **Calendar ID** from **Integrate calendar** (often your Gmail address) → `GOOGLE_CALENDAR_ID`.

## 8. Gmail outreach drafts
No setup. In AI Studio → Lead Generation, **Draft email** writes a short email and opens it
as a Gmail draft in your browser. You add the recipient, edit and send it yourself.

## 9. Langfuse (LLM observability)
1. Sign up at https://cloud.langfuse.com (free Hobby plan) and create a project.
2. **Settings → API Keys → Create new API keys**.
3. Set `LANGFUSE_PUBLIC_KEY=pk-lf-...` and `LANGFUSE_SECRET_KEY=sk-lf-...`
   (EU cloud is the default host; for US use `LANGFUSE_HOST=https://us.cloud.langfuse.com`).
Every AI call is then recorded with its model, prompt, output and duration.

## 10. Sentry (error monitoring)
1. Sign up at https://sentry.io (free Developer plan).
2. Create a **FastAPI** project → copy its DSN → `SENTRY_DSN` in `.env`.
3. Create a **React** project → copy its DSN → `VITE_SENTRY_DSN` in `frontend/.env`
   (and as a build argument for the frontend Docker image). Restart the frontend.

## 11. Browser extension
1. Open `chrome://extensions` and turn on **Developer mode**.
2. **Load unpacked** → select the `extension/` folder of this repo.
3. If SignalDesk is not on `http://localhost:5173`, open the extension's **Options** and set the address.
Right-click any page (or selected text) → **Send to SignalDesk**.

## 12. MCP server (use SignalDesk from Claude and other AI assistants)
```
cd mcp
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```
Add to your MCP client config (for Claude Desktop: `claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "signaldesk": {
      "command": "C:/path/to/signal-desk/mcp/.venv/Scripts/python.exe",
      "args": ["C:/path/to/signal-desk/mcp/signaldesk_mcp.py"],
      "env": {
        "SIGNALDESK_API_URL": "http://127.0.0.1:8000",
        "SIGNALDESK_EMAIL": "you@example.com",
        "SIGNALDESK_PASSWORD": "your-password"
      }
    }
  }
}
```
Tools: `ask_signaldesk`, `pending_findings`, `search_knowledge`, `recent_conversations`.
They are read-and-ask only; approving or rejecting stays in SignalDesk.
