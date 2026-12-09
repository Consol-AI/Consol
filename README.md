# Consol

Consol is a **product factory** for cross-functional teams: one shared workspace where product, engineering, design, and data lifecycles live side by side, with AI in the loop.

## What you can do

1. Open the factory and land on **Home**. If the workspace is not set up yet, Home asks you to **Set up your workspace** (pick a template — listing marketplace, software product, or blank — or describe the business). Consol proposes packs and objectives; nothing is created until you confirm. After setup, open **Workspace** for the control center (objectives, active packs, shortcuts). **Get help with…** lists capability packs — plain-language outcomes like grow search traffic, win partners, ship product changes, and know if it's working. Activating a pack creates the matching specialist teammate, seeds playbooks and Facts, and opens a Forge session; nothing runs until you confirm. **Needs you** lists work waiting at a human gate, failed work to retry or stop, and unconfirmed proposals. Type into the Forge box (or pick a suggestion) to open a new **session**.
2. Open **Work** to see running jobs (where you are needed) and **start a flow** with required input context.
3. Browse **Flows** to preview process templates (stages, owners, inputs, transitions) before starting or attaching them — or build your own: **New flow** (or **Customize** on a template) opens a canvas editor where you drag in nodes, connect outcomes, and edit settings, or describe the flow and let the model draft it. Every save is a version; **Save & activate** makes it startable from Work. Node types live in one registry (`src/lib/flows/graph/registry.ts`) — add an entry there to get a new palette item, config form, validation, and AI drafting support.
4. Start process flow templates (PM, software delivery, design, data analysis) — typed stages (`agent` / `human` / `script` / `http`) with transitions.
5. Open **Connectors** to see how GitHub, Cursor, Google, and Discord are wired up.
6. Advance **work items** through the flow (run agents, open PRs, approve human gates, run scripts).
7. Chat with **Forge AI** in a session (started from Home or **Sessions**), on a process, or on a specific item.
8. **Create teammate agents** (preset or blank) — each one is a Consol specialist and a deployable Agent SDK project under `agents/<slug>/`.
9. Keep a **Knowledge** base of markdown notes (write them in the app or import `.md` files; frontmatter `title` / `tags` are understood). Agent stages, teammates, and Forge chat search the workspace's notes and pull the relevant ones into their prompt; tag a note `pinned` to include it every time. Notes are one source behind the `KnowledgeSource` interface in `src/lib/knowledge/types.ts` — register another source (Notion, Drive, GitHub…) in `knowledgeBaseForOrg` and it is searched alongside notes.
10. Define **Facts** — a semantic layer of named metrics (`/app/facts`) so agents don't invent figures. Each fact has a key, meaning, unit, and a source (`manual`, `static`, or `HTTP JSON`). Hydrate on demand or on a cron schedule (worker job `fact.hydrate`). Enabled facts with a value are injected into Forge chat and agent-stage prompts as **Authoritative figures**.
11. Set **Targets** — measurable outcomes (`/app/targets`) such as “get to 100 users.” Link a Fact and a threshold; track progress on Workspace and Targets; ask AI to propose or refresh **Objectives** that move toward the number (confirm before they replace the prior set linked to that target). Active targets are injected into agent prompts as **Measurable targets**.

## Run locally

```bash
npm install
CONSOL_DEMO_AUTH=1 npm run dev
```

Open [http://127.0.0.1:43123](http://127.0.0.1:43123).

Without secrets, Consol uses:

- a local **PGlite** database under `.data/` (schema from `migrations/`)
- a **simulated Cursor identity** (`cursor/identity.dev.ts`) when `CONSOL_DEMO_AUTH=1` (dev builds only; see [Access control](#access-control))
- **mock AI replies** when no model key is set
- a **file registry** for agent teammates at `data/teammates.json`

### Background worker

Agent stages, script stages and external agent polling (Cursor) run as **jobs** in Postgres (`jobs` table), not inside web requests. A worker claims them with `FOR UPDATE SKIP LOCKED`, so you can run as many workers as you like.

- **Local dev with PGlite** (no `DATABASE_URL`): the worker starts inline inside `next dev` via `src/instrumentation.ts`. Nothing extra to run.
- **With Postgres**: run the web app and the worker as separate processes:

```bash
CONSOL_WORKER=off npm run dev   # web only
npm run worker                  # separate terminal
```

`CONSOL_WORKER=inline` forces the worker into the web process even with Postgres (handy for a single-container deploy). `npm run smoke:worker` checks the queue end to end.

### Self-host with Docker

One image runs every role (web, worker, migrate):

```bash
cp .env.example .env   # optional: GitHub / Cursor / model keys
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). Compose starts Postgres, applies migrations, then starts `web` and `worker`.

### Agent sandboxes (optional)

Coding agents can run inside an isolated **sandbox image** instead of on the worker host:

```bash
docker build -f Dockerfile.sandbox -t consol-sandbox:local .
export CONSOL_SANDBOX_RUNNER=docker
export CONSOL_SANDBOX_IMAGE=consol-sandbox:local
# worker needs a Docker API — locally that is usually the default socket
npm run worker
```

- **Self-host:** build and run the same `Dockerfile.sandbox` image with Docker on a laptop, VPS, or any cloud that can schedule containers. Bring your own `GITHUB_TOKEN` / model keys.
- **Hosted Consol (future plans):** same image on managed capacity, with quotas/metering around create — not a closed fork of the agent code.
- **Cursor** remains a BYO remote option when you do not want to operate containers.
- Host `claude-code` is still available for DIY demos; prefer sandbox for real isolation.

The worker must be able to talk to a Docker Engine (`CONSOL_DOCKER_BIN`, default `docker`). Mounting `/var/run/docker.sock` into the worker container is a privileged trust boundary — document it for your deploy; sandbox containers isolate agent code from the app filesystem, but the worker that can create them is powerful. `npm run smoke:sandbox` checks create → exec → destroy when Docker is available.

### Hosted on Railway

Create two services from this repo, both built from the `Dockerfile`, and point each at its config file (Service → Settings → Config-as-code):

| Service | Config file | Runs |
| --- | --- | --- |
| `web` | `deploy/railway/web.json` | `npm run start:web`, migrations as pre-deploy, health check at `/api/health` |
| `worker` | `deploy/railway/worker.json` | `npm run worker` (scale with replicas) |

Give both services the same variables: `DATABASE_URL` (reference the Railway Postgres), `CONNECTOR_TOKEN_SECRET`, model keys, GitHub/Cursor credentials. Set `CONSOL_WORKER=off` on `web`.

### Railway Postgres (testing)

A cheap Hobby Postgres lives in the Railway project **consol** (sleep enabled, 0.5 vCPU / 0.5 GB). Use it instead of PGlite when you want a shared durable DB:

```bash
# requires: railway CLI logged in + linked (or uses the consol project IDs in the script)
npm run db:railway-env
npm run db:migrate
CONSOL_DEMO_AUTH=1 npm run dev
```

That writes `.env.local` with the public TCP proxy URL (`*.rlwy.net`). Leave `DATABASE_URL` unset to fall back to PGlite.

## Teammates (agent specialists)

Teammates are hybrid: app-level specialists (persona, model, brief, tools) and real Agent SDK agents you can serve or deploy later.

### Create

1. Open **Teammates** in the sidebar, or `/app/teammates`.
2. Choose **Create teammate**.
3. Pick a **preset** (Engineer, Designer, Data analyst) or **Blank teammate** — equal entry points.
4. Set identity (name + slug), refine role/brief/model, confirm.
5. Consol scaffolds `agents/<slug>/` and registers the teammate, then opens chat.

### Local agent runtime

Chat works with an instruction-aware mock when the agent is not serving. For live Agent SDK turns:

```bash
npm run agents:serve -- <slug>
```

That runs `npx @grok/agent-sdk@0.7.0 serve` against `agents/<slug>/` on the port stored in `data/teammates.json` (starting at `44001`).

Production deploy UX for agents is intentionally out of scope for this slice.

## Access control

Everything under `/app` and `/api` requires a signed-in viewer. `src/proxy.ts` checks each request with the same rules the pages use (`resolveViewer` in `src/lib/access.ts`):

- Signed-out page visits (`GET`/`HEAD` under `/app`) redirect to `/login?returnTo=<path>`, and sign-in returns you there.
- Signed-out API calls, server actions and other non-`GET` requests get `401 {"error":"unauthorized"}`.
- Public without a session: `/`, `/login`, `/api/auth/*` (sign-in, callbacks, logout), `/api/health`, `/opengraph-image` and static assets (`PUBLIC_PATHS` in `src/lib/access.ts`).

A viewer is one of: a gate-signed Cursor identity (published on Cursor), a Google/GitHub `consol_session`, or — only when `CONSOL_DEMO_AUTH=1` **and** `NODE_ENV` is not `production` — the simulated Cursor viewer / demo teammate. Production builds (Docker, Railway, Vercel) therefore always require login, and signing out removes access.

## Sign in with Google

`/login` offers **Continue with Google** (OIDC authorization code + PKCE). After Google verifies the account, Consol issues its own `HttpOnly` session cookie (`consol_session`, 14 days). Sign out from the sidebar. A gate-signed Cursor identity still takes precedence when the app is published on Cursor. Locally, a Google session takes precedence over the simulated Cursor viewer.

Users are matched by Google `sub`. On first login, a Google account whose **verified** email matches an existing workspace member is linked to that member. Otherwise a new user `google:<sub>` is created with their own workspace. Unverified Google emails are rejected.

**Google Cloud Console setup** (once per environment: local, staging, prod):

1. In **APIs & Services → OAuth consent screen**, configure the app with scopes `openid`, `email`, `profile`. Add test users while the app is unverified (Google caps unverified apps at 100 users). Publish or verify it before production.
2. In **APIs & Services → Credentials → Create credentials → OAuth client ID**, choose type **Web application**.
3. Under **Authorized redirect URIs**, add `<origin>/api/auth/google/callback`. Locally that is `http://127.0.0.1:43123/api/auth/google/callback`. It must match exactly: scheme, host, port, and path. For **Connectors → Google Search Console**, also add `<origin>/api/connectors/search-console/oauth/callback` on the same client and enable the **Google Search Console API**.
4. Set the env vars below from your secret manager. Never commit them.

| Variable | Purpose |
| --- | --- |
| `GOOGLE_CLIENT_ID` | OAuth client id (enables the Google button) |
| `GOOGLE_CLIENT_SECRET` | OAuth client secret |
| `GOOGLE_REDIRECT_URI` | Optional; overrides `<request origin>/api/auth/google/callback`. Set it when behind a proxy that rewrites the host |
| `GOOGLE_ALLOWED_HD` | Optional; restricts sign-in to one Google Workspace domain (`hd` claim) |
| `SEARCH_CONSOLE_OAUTH_REDIRECT_URI` | Optional; overrides `<request origin>/api/connectors/search-console/oauth/callback` for the Search Console connector |
| `CONSOL_SESSION_SECRET` | **Required in production.** Signs session and OAuth-state cookies. Generate with `openssl rand -base64 32`. Dev falls back to a fixed value |

## Sign in with GitHub

`/login` also offers **Continue with GitHub** (OAuth authorization code with `state` and PKCE S256, scopes `read:user user:email`). It issues the same `consol_session` cookie as Google sign-in. The GitHub access token is used only during the callback, to read `/user` and `/user/emails`. It is never stored or logged.

Users are matched **only** by their numeric GitHub user id, so renaming a GitHub account keeps the same Consol user. On first login a new user `github:<id>` is created with their own workspace. Unlike Google, there is **no** automatic linking by email. Sign-in is blocked when the GitHub account has no verified email.

This is a **separate OAuth App** from Connectors → GitHub (`GITHUB_CLIENT_ID`, which requests `repo` scope and a different callback). Create one app per environment (local, staging, prod):

1. Go to **GitHub → Settings → Developer settings → OAuth Apps → New OAuth App**. For an org-owned app, use the org's settings instead.
2. Set **Homepage URL** to your origin. Set **Authorization callback URL** to `<origin>/api/auth/github/callback`, which locally is `http://127.0.0.1:43123/api/auth/github/callback`.
3. Generate a client secret and set the env vars below. Never commit them.

| Variable | Purpose |
| --- | --- |
| `GITHUB_LOGIN_CLIENT_ID` | OAuth App client id (enables the GitHub button) |
| `GITHUB_LOGIN_CLIENT_SECRET` | OAuth App client secret |
| `GITHUB_LOGIN_REDIRECT_URI` | Optional. Overrides `<request origin>/api/auth/github/callback`; set it when a proxy rewrites the host |

`CONSOL_SESSION_SECRET` (above) is also required in production. When the GitHub vars are unset, the button is hidden and `/api/auth/github` redirects to `/login?error=github_not_configured`.

## Optional environment

| Variable | Purpose |
| --- | --- |
| `CONSOL_DEMO_AUTH` | `1` skips login in local dev (simulated viewer). Ignored when `NODE_ENV=production` |
| `CONSOL_WORKER` | `inline` runs jobs inside the web process, `off` leaves them to `npm run worker` (default: inline only without `DATABASE_URL`) |
| `WORKER_CONCURRENCY` | Jobs one worker process runs at once (default `4`) |
| `DATABASE_URL` | Postgres connection (Railway for testing, or Cursor Apps when published) |
| `DATABASE_URL_UNPOOLED` | Direct Postgres URL for migrations |
| `DATABASE_SSL` | Set `0` to accept Railway’s self-signed public proxy cert |
| `ANTHROPIC_API_KEY` | Claude API key for Forge chat and agent stages (optional: the local `claude` CLI login is used otherwise) |
| `CONSOL_MODEL` | Default model ref `<provider>:<model>` (e.g. `anthropic:claude-opus-5-5`, `claude-cli`, `grok-cli`, `openai:gpt-4o-mini`, `gateway:<model>`). Default: workspace preference, then `ANTHROPIC_API_KEY`, then the `claude` CLI, then the `grok` CLI, then OpenAI, then Gateway |
| `CONSOL_MODEL_FALLBACKS` | Comma-separated model refs tried after the primary on rate-limit / capacity errors (other configured providers are also tried automatically) |
| `CONSOL_CODING_AGENT` | Build-stage coding agent: `sandbox`, `cursor`, or `claude-code`. Default: sandbox if `CONSOL_SANDBOX_RUNNER` is set, else Cursor if `CURSOR_API_KEY` is set, else host Claude Code if the CLI is installed |
| `CONSOL_CODING_AGENT_MODEL` | Optional `--model` for sandbox / host Claude Code runs |
| `CONSOL_AGENT_ALLOWED_TOOLS` | Comma-separated tool allowlist for sandbox / host Claude Code runs (default: file edits plus git status/diff/log, npm ci/install/lint/test, npx tsc) |
| `CONSOL_SANDBOX_RUNNER` | Sandbox backend: `docker` (or `none`). Enables isolated Build runs via `Dockerfile.sandbox` |
| `CONSOL_SANDBOX_IMAGE` | Image tag for sandbox containers (default `consol-sandbox:local`) |
| `CONSOL_SANDBOX_HARNESS` | Harness inside the sandbox (default `claude`) |
| `CONSOL_SANDBOX_HARNESS_BIN` | Optional override for the harness binary |
| `CONSOL_SANDBOX_TIMEOUT_MS` | Best-effort sandbox lifetime before destroy (default 2h) |
| `CONSOL_SANDBOX_DRY_RUN` | Force dry-run sandbox launches without creating a container |
| `CONSOL_DOCKER_BIN` | Docker CLI path (default `docker`) |
| `AI_GATEWAY_API_KEY` | Vercel AI Gateway key (`gateway:` models) |
| `OPENAI_API_KEY` | OpenAI key (`openai:` models) |
| `CONSOL_GITHUB_REPO` | Default `owner/repo` for software delivery (default: this checkout's `git remote get-url origin`) |
| `CONSOL_GITHUB_BASE_BRANCH` | Base branch for PRs (default: the remote's default branch) |
| `GITHUB_TOKEN` / `GH_TOKEN` | GitHub token for PRs/checks/merge (default: `gh auth token`) |
| `GITHUB_CLIENT_ID` | GitHub OAuth App client id |
| `GITHUB_CLIENT_SECRET` | GitHub OAuth App client secret |
| `GITHUB_OAUTH_REDIRECT_URI` | Optional callback URL override |
| `SEARCH_CONSOLE_OAUTH_REDIRECT_URI` | Optional Search Console connector callback override (reuses `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`) |
| `CONNECTOR_TOKEN_SECRET` | Encrypts stored OAuth tokens (falls back to `GITHUB_CLIENT_SECRET`). **Required on hosted deploys** — production encrypt fails closed without it; local/dev may use a reversible `plain.*` fallback |
| `CONSOL_GITHUB_DRY_RUN` | Force dry-run PR opens (`1`) even when OAuth is connected |
| `CURSOR_API_KEY` | Cursor Cloud Agents key for the Build stage |
| `CONSOL_CURSOR_DRY_RUN` | Force dry-run Cursor builds (`1`) even when a key is set |
| `CONSOL_LOCAL_CLIS` | Probe host for `claude` / `grok` / Cursor `agent` / `gh` on Connectors (`1` force on, `0` force off). Default: on in local/dev, off on production/Vercel/Railway |
| `CONSOL_CLAUDE_BIN` | Optional absolute path to the `claude` CLI |
| `CONSOL_GROK_BIN` | Optional absolute path to the `grok` CLI (also discovers `~/.grok/bin/grok`) |
| `CONSOL_CURSOR_BIN` | Optional absolute path to the Cursor CLI (`agent` / `cursor-agent`) |
| `DISCORD_PUBLIC_KEY` | Discord application public key (Interactions signature verification) |
| `DISCORD_APPLICATION_ID` | Discord application id |
| `DISCORD_BOT_TOKEN` | Bot token (register commands / invite; not required for inbound Interactions) |
| `DISCORD_GUILD_ID` | Optional guild id for instant command registration |
| `CONSOL_DISCORD_ORG_ID` | Workspace org the bot acts in |
| `CONSOL_DISCORD_ACTOR_SUB` | Membership `user_sub` used for Forge sessions from Discord |
| `CONSOL_DISCORD_ACTOR_NAME` | Display name for the actor (default `Discord`) |
| `CONSOL_PUBLIC_URL` | Public Consol origin for session links in Discord replies |

### Discord bot

Teammates can talk to **Forge** from Discord with `/consol ask`. Setup: **Connectors → Discord**, or:

1. Create a Discord application + bot; copy public key, application id, and bot token.
2. Set Interactions Endpoint URL to `https://<host>/api/discord/interactions`.
3. Set the env vars above (`CONSOL_DISCORD_ORG_ID` + `CONSOL_DISCORD_ACTOR_SUB` must match a real membership).
4. Run `npm run discord:register` (prints an invite URL).

Work and knowledge proposals still confirm in the Consol UI. Needs a long-lived Node host (e.g. Railway) so deferred replies can finish after the 3s Discord ack.

### Building Consol with Consol

No OAuth app or UI setup needed — everything comes from your local checkout and `.env.local`:

1. `gh auth login` (Consol uses `gh auth token` for PRs, checks, and merges), or set `GITHUB_TOKEN`.
2. For isolated Builds, build the sandbox image and set `CONSOL_SANDBOX_RUNNER=docker` (see [Agent sandboxes](#agent-sandboxes-optional)). Otherwise log in to the `claude` or `grok` CLI for host-local models / Claude Code builds, or set `CURSOR_API_KEY` for Cursor Cloud Agents. `ANTHROPIC_API_KEY` switches text generation to the API.
3. The default repo is this checkout's `origin` (override with `CONSOL_GITHUB_REPO`, or per work item via the **Repository** input).
4. From the Forge box on **Home** (or any session) ask for the work, e.g. "implement a footer changelog link in consol". Forge replies with a **work proposal** block (flow, title, goal, repository, acceptance). Edit it and press **Start**, or dismiss it. Nothing runs until you press Start. You can also use **Work → Start flow → Software delivery**. Without a model configured, only "ship: …" / "implement …" style messages are recognised.
5. Approve the spec — the coding agent opens a PR, **Validate** waits on the repo's CI checks, then you approve ship and Consol merges.
6. Without a Cursor key / GitHub token (or with `CONSOL_CURSOR_DRY_RUN=1` / `CONSOL_GITHUB_DRY_RUN=1`), those steps run as dry-runs.

When running locally, Consol probes CLIs on this machine (`claude`, `grok`, Cursor `agent` / `cursor-agent`, and `gh`). The **Models** page lists Grok CLI alongside Claude Code / API providers for Forge chat, and shows each coding agent (Claude Code, Cursor, Sandbox) as a card with its command-line tool status (Ready / Sign-in needed / Not installed), install instructions when it's missing, and a **Refresh status** button to pick up a sign-in done in a terminal. It also shows which agent **Auto** picks and why. The GitHub connector page uses the `gh` probe. The local Cursor CLI is detected but not used by Builds yet; Cursor Builds need a Cloud Agents API key. Set `CONSOL_LOCAL_CLIS=0` to disable probing (it is off by default under `NODE_ENV=production`, Vercel and Railway).

### Models and coding agents

- Text models are interchangeable via **Models**, the chat model picker, `CONSOL_MODEL`, or a per-stage `model` in a flow definition (`src/lib/models/`).
- When Claude (or any primary) hits a rate limit or capacity error, Consol fails over to `CONSOL_MODEL_FALLBACKS` and then any other configured provider keys — so you can keep working instead of waiting out the hour.
- The Build stage's coding agent is picked by the stage's `agent` config (`auto` by default; see `CONSOL_CODING_AGENT`; providers in `src/lib/coding-agents/` — `sandbox`, `cursor`, `claude-code`).

Do not commit secrets. Published apps get `DATABASE_URL` from Cursor when `cursor-app.json` declares a Postgres database. For Railway testing, prefer `npm run db:railway-env`.

## Stack

- Next.js App Router + TypeScript + Tailwind + shadcn/ui
- Cursor app identity for private/team viewers
- Postgres via `pg`, with PGlite locally
- Anthropic SDK (Claude) by default, Vercel AI SDK for OpenAI / Gateway models
- `@grok/agent-sdk` projects under `agents/` for teammate specialists
