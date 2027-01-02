# The Atlas API

A Cloudflare Worker that gives Atlas optional accounts: Account Sync and the assistant (see "Accounts and the
assistant" in the main README, and DECISIONS.md for why it is built this way).

| Path | What |
|---|---|
| `GET /v1/health` | `{"ok":true}`; no sign-in needed. |
| `/v1/git/...` | The GitHub REST calls GitHub Sync makes, answered from the account's own store (git.ts). |
| `POST /v1/assistant` | The assistant, for its owners only: OpenRouter when its key is set (openrouter.ts), otherwise Gemini, with a daily limit per account (assistant.ts). |
| `DELETE /v1/account` | Deletes everything stored for the account. |

Every path but the health check needs `Authorization: Bearer <Firebase ID token>` of an account with a verified
email (auth.ts). Browsers may call it only from `ALLOWED_ORIGINS`.

## Set it up

1. **Firebase project (sign-in).** At https://console.firebase.google.com, add a project (Analytics not needed).
   - Build › Authentication › Get started › Sign-in method: enable **Google** and **Email/Password**.
   - Authentication › Settings › Authorized domains: add `linusip.github.io`.
   - Project settings › General › Your apps › Web (`</>`): register "Atlas". Copy `apiKey`, `authDomain`,
     `projectId` and `appId` into `src/account/config.ts` (`DEFAULTS`), and `projectId` into
     `FIREBASE_PROJECT_ID` in `wrangler.toml`. These values are public; they grant nothing.
2. **Who may use the assistant, and its model.** In the same place as the Gemini key below, add two secrets:
   `OWNERS` (the account's email, or several with commas; the email must be verified) and `OPENROUTER_API_KEY`
   (from https://openrouter.ai/keys; set a spending limit on it). Without `OWNERS` the assistant answers nobody,
   unless `ASSISTANT_PUBLIC` is `"1"`. With an OpenRouter key Gemini is not used. The model is `OPENROUTER_MODEL`
   in wrangler.toml. Press Deploy after adding them.
3. **Gemini key** (only without an OpenRouter key). Cloudflare dashboard › Workers & Pages › `atlas-api` › Settings › Variables and Secrets › Add:
   type Secret, name `GEMINI_API_KEY`, the key from https://aistudio.google.com/apikey. Or
   `npx wrangler secret put GEMINI_API_KEY` here. Never put it in a file.
4. **Deploy.** From this folder: `npx wrangler deploy`. The D1 database (`atlas-accounts`) creates its tables on
   first use; `schema.sql` is the same schema, for `npx wrangler d1 execute atlas-accounts --remote --file schema.sql`.
5. Put the Worker's address (`https://atlas-api.<subdomain>.workers.dev`) in `api` in `src/account/config.ts`, and
   deploy the app.

## Settings (`[vars]` in wrangler.toml)

| Name | Default | |
|---|---|---|
| `FIREBASE_PROJECT_ID` | | The Firebase project the sign-in tokens must come from. |
| `ALLOWED_ORIGINS` | the Pages site and the two local ports | Comma-separated. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` (busy: `gemini-3.5-flash`) | Any Gemini model that supports function calling. |
| `DAILY_LIMIT` | `100` | Assistant messages per account per day (UTC). |

## Limits

50 MB of sync data per account, 2 MB per file, the last 20 commits kept. A request body up to 3 MB; a
conversation up to 400 KB and 80 turns; answers up to 4,096 tokens.
