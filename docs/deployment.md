# Deployment guide

The app needs **Node.js + PostgreSQL**, so it runs on a server or a container platform (GitHub Pages only hosts the static preview).
The repository ships a complete, tested stack for one Linux server:

| Part | File | What it does |
|---|---|---|
| App image | `Dockerfile` | Builds Next.js; on start applies migrations (idempotent), optionally seeds demo data, starts the server as the unprivileged `node` user; health check `/api/health` |
| Stack | `docker-compose.yml` | PostgreSQL 16 (persistent volume), app, Caddy reverse proxy, hourly housekeeping job |
| Proxy | `deploy/Caddyfile` | Automatic HTTPS for your domain, gzip/zstd, appends the client IP to `X-Forwarded-For` (used by the rate limits) |
| Settings | `deploy/.env.production.example` | The values you fill in (copy to `.env.production`, which git ignores) |

Tested locally on 29 Nov 2026: image build, first start on an empty database (migrations + demo seed), restart (migrations re-checked, seed skipped),
health check through the proxy, page-by-page browser smoke for every role, offline technician e2e, shop e2e with PDF download, security probe,
housekeeping job (accepted with the secret, 403 without).

## 1. What you need

- A Linux server (VM) with Docker Engine and the Compose plugin. Suggested start: 2 vCPU, 4 GB RAM, 40 GB disk (the image build needs about 2 GB RAM).
  For personal-data rules (DPDP Act) prefer a provider region in India; confirm with your advisor.
- A domain or sub-domain (for example `lifts.example.in`) with a DNS **A record** pointing to the server's public IP.
- Ports 80 and 443 open to the internet; keep the database port closed (the stack never publishes it).

## 2. First start

```sh
git clone <your repository> aiec && cd aiec
cp deploy/.env.production.example .env.production
# edit .env.production: generate each secret with  openssl rand -hex 32
#   PUBLIC_URL=https://lifts.example.in   SITE_ADDRESS=lifts.example.in
docker compose --env-file .env.production up -d --build
docker compose --env-file .env.production logs -f app     # wait for "Ready"
curl https://lifts.example.in/api/health                   # {"ok":true,"db":"up"}
```

Caddy requests the HTTPS certificate on the first visit to the domain. For a first test without a domain keep `SITE_ADDRESS=:80` and open `http://<server-ip>`.

## 3. Demo mode or real customers

| Setting | Demo (show the app) | Real customers |
|---|---|---|
| `AUTH_SANDBOX` | `true`: sandbox sign-in buttons; the yellow "Demo environment" banner is shown on every page | `false`: sign-in by one-time SMS code, which needs an SMS provider (not integrated yet) |
| `SEED_DEMO_IF_EMPTY` | `true`: labelled demo data is created once, only when the database has no users | `false` |

Never switch a database that holds demo data to real customers: start real use on a fresh database (new `pgdata` volume).

## 4. Backups and restore

Uploaded files (photos, documents) are stored in PostgreSQL, so a database dump is a complete backup. Example daily cron on the server:

```sh
0 2 * * * cd /path/to/aiec && docker compose --env-file .env.production exec -T db pg_dump -U aiec -Fc aiec > backups/aiec-$(date +\%F).dump
```

Copy the dumps off the server (another region or provider). Restore into an empty database:

```sh
docker compose --env-file .env.production exec -T db pg_restore -U aiec -d aiec --clean --if-exists < backups/aiec-YYYY-MM-DD.dump
```

Test a restore before go-live.

## 5. Updates

```sh
git pull
docker compose --env-file .env.production up -d --build   # migrations run automatically on start
```

Take a backup first. Migrations only add or change schema; they never delete business data.

## 6. Using a managed platform instead

The image runs on any container platform (for example Render, Railway, Fly.io, AWS App Runner, Google Cloud Run, Azure Container Apps) with a
managed PostgreSQL 16:

- Set `DATABASE_URL`, `APP_SECRET`, `NEXT_PUBLIC_APP_URL`, `AUTH_SANDBOX`, `SEED_DEMO_IF_EMPTY` and, if used, the webhook secrets.
- The database user must be allowed to create a role: the first migration creates the row-level-security role `aiec_app`
  (`create role aiec_app nologin` and `grant aiec_app to <user>`). If the provider does not allow that, ask its support to create the role first.
- Set `TRUSTED_PROXY_HOPS` to the number of proxies the platform puts in front of the app (check the platform's documentation on
  `X-Forwarded-For`); the public enquiry and sign-in rate limits depend on it.
- Use the platform's health check on `/api/health`, and schedule an hourly `POST /api/jobs/housekeeping` with the header
  `Authorization: Bearer <APP_SECRET>`.
- These platform setups have not been tested yet, except Render (below); the Docker Compose stack has.

### Render demo (tested 29 Nov 2026)

`render.yaml` is a Blueprint for a **free demo** in Singapore: free PostgreSQL 16 (`gptmarket-demo-db`) and a free Docker web service
(`gptmarket-demo`) with sandbox sign-in and labelled demo data; Render wires `DATABASE_URL` and generates `APP_SECRET`, so no secret is in
the repository. Live at https://gptmarket-demo.onrender.com, auto-deploys on pushes to the branch. Verified: first boot created the schema
(including the `aiec_app` role) and the demo data; browser smoke for all roles in Hindi and Marathi; security probe passes except the two
expected demo differences (sandbox sign-in is on by design; a SQL-like cookie is refused with 403 by Render's edge firewall instead of the app's 401).
Limits of the free tier: the service sleeps after about 15 idle minutes (first visit then takes about a minute), the free database expires
after 30 days (29 Dec 2026), and there is no hourly housekeeping job (Render cron jobs are paid). Not for real customers.

## 7. Before real customers

See README "Before going live": SMS provider, real secrets, Razorpay keys after merchant onboarding, engineer-approved compatibility rules,
compliance register, real supplier / partner / price data, load test and an independent security review.
