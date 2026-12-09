# Hosting on Cloudflare, with the admin panel

The site runs on Cloudflare Pages at https://abdullohshavkatjonov.pages.dev.

- **Pages** builds the Jekyll site from `main` on every push and runs the small API in `functions/`.
- **The admin panel** is at `/admin`: posts, photos & videos, projects, bio, settings, the
  video library, and comment approval. Saving commits to this GitHub repository, and
  Cloudflare rebuilds the site (about 2 minutes).
- **Cloudflare Stream** stores and plays videos (up to 6 hours each), in the right quality for
  each viewer's connection. **D1** stores likes, comments and reviews.
- **Comments and reviews wait for your approval** before anyone else sees them.

Setup takes about 15 minutes and is all done in the dashboards. Nobody else needs access to your accounts.

## 1. Put the code on `main`

Merge this branch into `main` on GitHub.

## 2. Create the Pages project

1. Go to https://dash.cloudflare.com → **Workers & Pages → Create → Pages → Connect to Git**.
2. Choose the repository `LinusIp/abdullohshavkatjonov`.
3. Build settings:
   - **Project name:** `abdullohshavkatjonov` (gives the `.pages.dev` address; if you pick
     another name, update `url` in `_config.cloudflare.yml`)
   - **Production branch:** `main`
   - **Framework preset:** None
   - **Build command:** `LANG=C.UTF-8 bundle exec jekyll build --config _config.yml,_config.cloudflare.yml`
   - **Build output directory:** `_site`
4. **Save and Deploy.** The site works now; the admin, likes and comments need steps 3 to 6.

## 3. Create the database

1. Dashboard → **Storage & Databases → D1 → Create database**, name it `site-db`.
   Its tables are created automatically the first time the site uses it.
2. Open the Pages project → **Settings → Bindings → Add → D1 database**:
   variable name `DB`, database `site-db`.

## 4. Turn on Cloudflare Stream

Stream is a paid add-on (see Costs below).

1. Dashboard → **Media → Stream** (or **Stream** in the sidebar) and subscribe.
2. Note your **Account ID**: it is on the right of the Stream page (also in the browser address
   bar, right after `dash.cloudflare.com/`).
3. Make an API token for the admin: dashboard → your profile icon → **My Profile → API Tokens →
   Create Token → Create Custom Token**.
   - **Name:** `site videos`
   - **Permissions:** *Account* → *Stream* → *Edit*
   - **Account Resources:** your account
   - **Continue to summary → Create Token**, and copy it (it is shown once).

Videos upload from your browser straight to Stream; this token only lets the site start an
upload, list your videos and delete them.

## 5. Make a GitHub token for the admin

The admin saves your edits to GitHub with this token.

1. Go to https://github.com/settings/personal-access-tokens/new (fine-grained token).
2. **Token name:** `site admin`. **Expiration:** up to 1 year (put a reminder in your calendar to renew it).
3. **Repository access:** *Only select repositories* → `abdullohshavkatjonov`.
4. **Permissions → Repository permissions → Contents:** *Read and write*.
5. **Generate token** and copy it (it is shown once).

## 6. Add the settings

Pages project → **Settings → Variables and Secrets → Add** (for **Production**):

| Name | Type | Value |
|---|---|---|
| `ADMIN_PASSWORD` | Secret | The password you will use at `/admin`. Make it long (16+ characters). |
| `SESSION_SECRET` | Secret | Any random text of 40+ characters, for example from a password generator. You never type it anywhere else. |
| `GITHUB_TOKEN` | Secret | The token from step 5. |
| `GITHUB_REPO` | Text | `LinusIp/abdullohshavkatjonov` |
| `STREAM_ACCOUNT_ID` | Text | The Account ID from step 4. |
| `STREAM_API_TOKEN` | Secret | The Stream token from step 4. |

Then **Deployments → (latest) → … → Retry deployment**, so the new settings are picked up.

Open https://abdullohshavkatjonov.pages.dev/admin and sign in. If something is still missing,
the admin shows a yellow box saying which part.

## 7. Optional: a spam check on comments (Turnstile)

Comments always wait for your approval, and they are rate-limited. To also stop bots:

1. Dashboard → **Turnstile → Add widget**: name `site`, hostname `abdullohshavkatjonov.pages.dev`, mode *Managed*.
2. Add two more settings to the Pages project: `TURNSTILE_SITE_KEY` (Text) and
   `TURNSTILE_SECRET` (Secret), then retry the deployment.

## Day to day

- **Write or edit:** `/admin` → Blog posts. The toolbar inserts images, Stream videos, and YouTube videos.
- **Videos:** upload in `/admin` → Video library, or straight from a post or gallery entry.
  After the upload, Stream needs a few minutes to prepare the video; the library shows when
  it is ready. You can save the post or photo before then.
- **Daily photos and videos:** `/admin` → Photos & videos → *New*. A photo, a video, or both
  (the photo is then shown before the video plays).
- **Comments and reviews:** new ones wait in `/admin` → Comments & reviews. Nothing shows on
  the site until you press **Approve**. A review is a comment with a star rating.
- Changes to content appear on the live site about 2 minutes after you save.
  Likes and comment approvals are instant.

## Costs

Everything except Stream fits Cloudflare's free tiers at personal-site traffic: Pages builds
(500 a month), Functions (100,000 requests a day) and D1 (5 GB).

**Stream** is billed by minutes of video, not file size: about US$5 a month per 1,000 minutes
stored, plus US$1 per 1,000 minutes watched. The smallest plan is US$5 a month. For example,
5 hours of video stored and watched for 2,000 minutes in a month comes to roughly US$7.
Check the Stream page in the dashboard for current prices. While an upload is in progress,
Stream sets aside its length (plus 2 minutes) from your stored minutes.

## Optional

- **Custom domain:** Pages project → **Custom domains**. Then change `url` in `_config.cloudflare.yml`.
- **Turn off GitHub Pages** once you are happy: GitHub → **Settings → Pages**, then delete
  `.github/workflows/jekyll-gh-pages.yml`. Comments, likes and the admin only work on the Cloudflare copy.
- **Pages CMS** (`.pages.yml`) still works alongside the admin; delete `.pages.yml` if you no longer use it.

## Local preview

    bundle install
    LANG=C.UTF-8 bundle exec jekyll build --config _config.yml,_config.cloudflare.yml
    npx wrangler pages dev _site --d1 DB

Put local settings (`ADMIN_PASSWORD`, `SESSION_SECRET`, `GITHUB_TOKEN`, `GITHUB_REPO`,
`STREAM_ACCOUNT_ID`, `STREAM_API_TOKEN`) in a
`.dev.vars` file next to `_config.yml`; it is git-ignored.
