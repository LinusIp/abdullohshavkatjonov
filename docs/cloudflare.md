# Hosting on Cloudflare, with the admin panel

The site runs on Cloudflare Pages at https://abdullohshavkatjonov.pages.dev.

- **Pages** builds the Jekyll site from `main` on every push and runs the small API in `functions/`.
- **The admin panel** is at `/admin`: posts, photos & videos, projects, bio, settings, the
  video library, and comment approval. Saving commits to this GitHub repository, and
  Cloudflare rebuilds the site (about 2 minutes).
- **R2** stores videos of any length. **D1** stores likes, comments and reviews.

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
4. **Save and Deploy.** The site works now; the admin, likes and comments need steps 3 to 5.

## 3. Create the database and the video storage

1. **D1:** dashboard → **Storage & Databases → D1 → Create database**, name it `site-db`.
   Its tables are created automatically the first time the site uses it.
2. **R2:** dashboard → **R2 Object Storage**. The first time, Cloudflare asks you to turn R2 on
   (it may ask for a payment card even on the free tier). Then **Create bucket**, name it `site-videos`.
3. Open the Pages project → **Settings → Bindings → Add**:
   - **D1 database:** variable name `DB`, database `site-db`
   - **R2 bucket:** variable name `MEDIA`, bucket `site-videos`

## 4. Make a GitHub token for the admin

The admin saves your edits to GitHub with this token.

1. Go to https://github.com/settings/personal-access-tokens/new (fine-grained token).
2. **Token name:** `site admin`. **Expiration:** up to 1 year (put a reminder in your calendar to renew it).
3. **Repository access:** *Only select repositories* → `abdullohshavkatjonov`.
4. **Permissions → Repository permissions → Contents:** *Read and write*.
5. **Generate token** and copy it (it is shown once).

## 5. Add the settings

Pages project → **Settings → Variables and Secrets → Add** (for **Production**):

| Name | Type | Value |
|---|---|---|
| `ADMIN_PASSWORD` | Secret | The password you will use at `/admin`. Make it long (16+ characters). |
| `SESSION_SECRET` | Secret | Any random text of 40+ characters, for example from a password generator. You never type it anywhere else. |
| `GITHUB_TOKEN` | Secret | The token from step 4. |
| `GITHUB_REPO` | Text | `LinusIp/abdullohshavkatjonov` |

Then **Deployments → (latest) → … → Retry deployment**, so the new settings are picked up.

Open https://abdullohshavkatjonov.pages.dev/admin and sign in. If something is still missing,
the admin shows a yellow box saying which part.

## 6. Optional: a spam check on comments (Turnstile)

Comments always wait for your approval, and they are rate-limited. To also stop bots:

1. Dashboard → **Turnstile → Add widget**: name `site`, hostname `abdullohshavkatjonov.pages.dev`, mode *Managed*.
2. Add two more settings to the Pages project: `TURNSTILE_SITE_KEY` (Text) and
   `TURNSTILE_SECRET` (Secret), then retry the deployment.

## Day to day

- **Write or edit:** `/admin` → Blog posts. The toolbar inserts images, videos of any length, and YouTube videos.
- **Daily photos and videos:** `/admin` → Photos & videos → *New*. A photo, a video, or both
  (the photo is then shown before the video plays).
- **Comments and reviews:** they appear under each post and in the gallery viewer once you
  approve them in `/admin` → Comments & reviews. A review is a comment with a star rating.
- Changes to content appear on the live site about 2 minutes after you save.
  Likes and comment approvals are instant.

## Costs

On Cloudflare's free tiers this site costs nothing at normal personal-site traffic:
Pages builds (500 a month), Functions (100,000 requests a day), D1 (5 GB), and R2
(10 GB of videos, with no charge for people watching). Past 10 GB, R2 storage is about
US$0.015 per GB per month.

## Optional

- **Custom domain:** Pages project → **Custom domains**. Then change `url` in `_config.cloudflare.yml`.
- **Turn off GitHub Pages** once you are happy: GitHub → **Settings → Pages**, then delete
  `.github/workflows/jekyll-gh-pages.yml`. Comments, likes, videos and the admin only work on the Cloudflare copy.
- **Pages CMS** (`.pages.yml`) still works alongside the admin; delete `.pages.yml` if you no longer use it.

## Local preview

    bundle install
    LANG=C.UTF-8 bundle exec jekyll build --config _config.yml,_config.cloudflare.yml
    npx wrangler pages dev _site --d1 DB --r2 MEDIA

Put local settings (`ADMIN_PASSWORD`, `SESSION_SECRET`, `GITHUB_TOKEN`, `GITHUB_REPO`) in a
`.dev.vars` file next to `_config.yml`; it is git-ignored.
