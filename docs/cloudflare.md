# Hosting on Cloudflare Pages

The site builds on Cloudflare Pages and is served at
https://abdullohshavkatjonov.pages.dev. Cloudflare rebuilds it on every push to
`main`, including edits saved in Pages CMS.

## One-time setup (Cloudflare dashboard)

1. Sign in at https://dash.cloudflare.com (a free account is enough).
2. Go to **Workers & Pages → Create → Pages → Connect to Git**.
3. Authorise GitHub and pick the repository `LinusIp/abdullohshavkatjonov`.
4. Fill in the build settings:
   - **Project name:** `abdullohshavkatjonov` (this gives the `.pages.dev` address;
     if you pick another name, update `url` in `_config.cloudflare.yml`)
   - **Production branch:** `main`
   - **Framework preset:** None
   - **Build command:**
     `LANG=C.UTF-8 bundle exec jekyll build --config _config.yml,_config.cloudflare.yml`
   - **Build output directory:** `_site`
5. Click **Save and Deploy**. The first build takes a few minutes.

Ruby's version comes from `.ruby-version`; the gems come from `Gemfile`.

## Optional

- **Custom domain:** in the Pages project open **Custom domains**, add it, then
  change `url` in `_config.cloudflare.yml` to that domain.
- **Turn off GitHub Pages** once the Cloudflare site looks right: in GitHub open
  **Settings → Pages** and unpublish, then delete
  `.github/workflows/jekyll-gh-pages.yml`. Until then both copies stay live.

## Posting photos and videos

In Pages CMS open **Daily Photos & Videos → Add**. Use a photo, a video, or both;
for a video, the photo is shown as the still before it plays. Cloudflare Pages
refuses any single file over **25 MB**, so trim or compress longer clips first.
For longer videos, upload them to YouTube and add them as a Project instead.

## Local preview

    bundle install
    LANG=C.UTF-8 bundle exec jekyll serve --config _config.yml,_config.cloudflare.yml
