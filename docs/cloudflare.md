# How the site runs on Cloudflare

Live site: https://abdullohshavkatjonov.pages.dev · Admin: https://abdullohshavkatjonov.pages.dev/admin

Everything is hosted, stored and built on Cloudflare:

| What | Where |
|---|---|
| Pages, design, admin panel, API (`functions/`) | Cloudflare Pages project `abdullohshavkatjonov` |
| Posts, gallery entries, projects, bio, settings | D1 database `site-db`, table `content` |
| Likes, comments, reviews | D1 database `site-db` |
| Images | R2 bucket `site-media`, served at `/media/…` |
| Videos | Cloudflare Stream |

GitHub (`LinusIp/abdullohshavkatjonov`) holds only the site's code: templates, styles, scripts
and the admin. It contains no posts or photos. The old GitHub Pages copy at
`linusip.github.io/abdullohshavkatjonov` is frozen as it was when content moved to Cloudflare.

## How a save reaches the site

1. You save in `/admin`. Text goes into D1, images into R2.
2. The admin calls the project's deploy hook (`DEPLOY_HOOK_URL`), which starts a Pages build.
3. The build runs `cloudflare/build/pull-content.mjs`, which downloads all content from the live
   site's `/api/build/export` (protected by `BUILD_TOKEN`) and writes the files Jekyll needs.
   If it cannot get the content, the build stops and the current site stays up.
4. Jekyll builds the pages and Cloudflare publishes them, about 2 minutes after the save.

Likes, comment approvals and videos do not need a rebuild.

## Settings in the Pages project

Workers & Pages → `abdullohshavkatjonov` → **Settings**.

**Build:** build command
`node cloudflare/build/pull-content.mjs && LANG=C.UTF-8 bundle exec jekyll build --config _config.yml,_config.cloudflare.yml`,
output directory `_site`, production branch `main`.

**Bindings:** D1 database `DB` → `site-db`; R2 bucket `MEDIA` → `site-media`.

**Variables and Secrets (Production):**

| Name | Type | What it is |
|---|---|---|
| `ADMIN_PASSWORD` | Secret | Your password for `/admin`. You set this yourself. |
| `SESSION_SECRET` | Secret | Random; signs admin sign-ins. Generated automatically, never needed by you. |
| `BUILD_TOKEN` | Secret | Random; lets the build read the content. Generated automatically. |
| `DEPLOY_HOOK_URL` | Secret | Starts a rebuild after a save. Generated automatically. |
| `STREAM_ACCOUNT_ID` | Text | Your Cloudflare account ID, for Stream. |
| `STREAM_API_TOKEN` | Secret | API token with *Account → Stream → Edit*. You set this yourself. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | Text, Secret | Optional "I am human" check on comments. |

After changing a setting, start a new deployment (Deployments → latest → … → Retry deployment)
so it takes effect.

## Day to day

- **Posts, photos & videos, projects, bio, settings:** `/admin`. Changes appear in about 2 minutes.
- **Videos:** `/admin` → Video library, or from a post or gallery entry. Stream needs a few
  minutes to prepare a new video; the library shows when it is ready.
- **Comments and reviews:** new ones wait in `/admin` → Comments & reviews and appear only after
  you press **Approve**. A review is a comment with a star rating.
- **Backup:** `/admin` → **Download backup** saves every post, gallery entry, project and your
  bio as one file. Images stay in R2 (bucket `site-media`). Do this now and then.

## Costs

Pages, Functions, D1 and R2 stay within Cloudflare's free tiers at personal-site traffic
(R2: 10 GB free; the site's images are about 50 MB). Cloudflare Stream is paid: about US$5 a
month per 1,000 minutes of video stored plus US$1 per 1,000 minutes watched. Check the Stream
page in the dashboard for current prices.

## Working on the code locally

    bundle install
    BUILD_TOKEN=<the token> node cloudflare/build/pull-content.mjs   # downloads the content
    LANG=C.UTF-8 bundle exec jekyll build --config _config.yml,_config.cloudflare.yml
    npx wrangler pages dev _site --d1 DB --r2 MEDIA

Local settings go in a git-ignored `.dev.vars` file next to `_config.yml`. The downloaded content
folders (`_posts`, `_gallery`, `_projects`, `_data/bio.yml`, `_data/settings.yml`) are
git-ignored, so they are never committed by accident.
