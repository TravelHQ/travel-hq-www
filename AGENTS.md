# AGENTS.md — Travel HQ Marketing Site (`TravelHQ/travel-hq-www`)

This repository hosts the static marketing site (`thetravelhq.app` and `www.thetravelhq.app`), deployed to Cloudflare Workers Static Assets from `public/`.

## Local Setup & Validation

Run the exact same commands executed by `.github/workflows/ci.yml` before pushing any branch or opening a pull request:

```bash
npm ci
npm run check
```

### Individual Validation Scripts

- `npm run lint:html` — Validates all HTML files under `public/` in strict mode (`html-validate --max-warnings 0 "public/**/*.html"`).
- `npm run lint:css` — Validates all CSS files under `public/` in strict mode (`stylelint --max-warnings 0 "public/**/*.css"`).
- `npm run check:links` — Verifies that all relative page links, local asset references in `public/assets/`, CSS `url(...)` paths, and `#fragment` anchors resolve within `public/` (`node scripts/check-links.mjs`).
- `npm run check:deploy` — Runs a credential-free Cloudflare Workers dry-run (`npx --no-install wrangler deploy --dry-run`) to validate `wrangler.toml` and static asset bundling.

## Repository Guardrails

- **Secret isolation**: Never pass `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, or `environment: production` into `.github/workflows/ci.yml`, the `validate` job in `.github/workflows/deploy.yml`, or any pull-request-triggered workflow.
- **Deploy workflow**: `.github/workflows/deploy.yml` runs `npm run check` in a secret-free `validate` job before production deployment (`deploy` requires `needs: validate`). Keep `package-manager-cache: false`, `cancel-in-progress: false`, and the production environment/actor guards in `.github/workflows/deploy.yml` intact so PR caches never influence production deploys and broken builds never reach Cloudflare Workers.
- **Production routes**: Do not alter the `routes` or `[assets]` configuration in `wrangler.toml` unless explicitly requested.
- **Strict checks**: Do not weaken `.htmlvalidate.json`, `.stylelintrc.json`, or `scripts/check-links.mjs` to mask errors. Fix the underlying HTML, CSS, asset path, or config issue instead.

## Branch Protection (`main` Ruleset)

While `.github/workflows/deploy.yml` gates production deploys on `validate`, repository admins should also apply the **`Protect main with PR CI`** ruleset on `main` (`~DEFAULT_BRANCH`) so unvalidated pull requests are blocked before merge. The ruleset requires the **`Validate static site`** status check from `.github/workflows/ci.yml`.

### Apply via GitHub CLI (`gh api`)

```bash
gh api \
  --method POST \
  -H "Accept: application/vnd.github+json" \
  /repos/TravelHQ/travel-hq-www/rulesets \
  --input - <<'EOF'
{
  "name": "Protect main with PR CI",
  "target": "branch",
  "enforcement": "active",
  "conditions": {
    "ref_name": {
      "include": ["~DEFAULT_BRANCH"],
      "exclude": []
    }
  },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": true,
        "required_status_checks": [
          {
            "context": "Validate static site",
            "integration_id": 15368
          }
        ]
      }
    }
  ]
}
EOF
```

### Apply via GitHub Web UI

1. Open **Settings → Rules → Rulesets → New ruleset → New branch ruleset**.
2. Name it `Protect main with PR CI`, set **Enforcement status** to **Active**, and target **Default branch** (`main`).
3. Enable **Restrict deletions**, **Block force pushes**, **Require a pull request before merging**, and **Require status checks to pass**.
4. Under **Required status checks**, add **`Validate static site`** (source: GitHub Actions) and enable **Require branches to be up to date before merging**.
5. Click **Create**.
