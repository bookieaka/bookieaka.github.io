# GitHub Pages and Cloudflare Worker

The site files run on GitHub Pages. A Cloudflare Worker streams the public Google
Drive media so the files do not need to be copied into this repository.

## 1. Publish the site on GitHub Pages

1. Create a GitHub repository for this site and push the project to its `main`
   branch. GitHub Pages availability for private repositories depends on your
   GitHub plan. The published page is public either way. If the repository is
   public, all tracked source files are public too; the Pages workflow publishes
   only the site files listed below.
2. In the repository, open **Settings → Pages** and set the build and deployment
   source to **GitHub Actions**.
3. The workflow at `.github/workflows/pages.yml` publishes only the page, its
   stylesheet, the media script, and the motto mask. It does not publish the
   local Node server or the Affinity design source files.
4. Wait for the **Deploy static site to GitHub Pages** workflow to finish. The
   site origin will look like `https://USERNAME.github.io` (or your custom
   domain). For a project site, the project name is a path after that origin;
   it is not part of the origin value used below.

## 2. Deploy the media proxy

Install Node.js and Wrangler, then sign in to Cloudflare:

```powershell
npm install --global wrangler
wrangler login
```

The Pages origin `https://bookieaka.github.io` is already included in
`wrangler.toml`. If you use a custom domain, add its origin to the
comma-separated list too:

```toml
[vars]
ALLOWED_ORIGINS = "http://localhost:3000,http://localhost:8787,https://bookieaka.github.io,https://your-custom-domain.example"
```

Deploy the Worker from the project directory:

```powershell
wrangler deploy
```

Wrangler prints a URL similar to
`https://bookieaka-drive-media.ACCOUNT.workers.dev`.

## 3. Connect the site to the Worker

Set the `media-proxy-url` meta tag in `index.html` to the Worker URL:

```html
<meta name="media-proxy-url" content="https://bookieaka-drive-media.ACCOUNT.workers.dev">
```

Commit and push this change. GitHub Actions will publish the updated page. Keep
the URL free of a trailing slash. Leave the tag empty when using the local
`node .\server.mjs` preview.

## Local preview

The existing Node server still serves the page and proxies media locally:

```powershell
node .\server.mjs
```

Open `http://localhost:3000`. If testing the Worker itself locally, run
`wrangler dev` and include its local origin in `ALLOWED_ORIGINS`.

## Media access and maintenance

The Worker only accepts the Drive file IDs listed in both `js/media.js` and
`src/index.js`. When adding or removing media, update both lists. Drive files
must remain accessible to anyone with the link. All listed file IDs and their
media are public to site visitors; this proxy does not make them private. The
origin check protects browser access from other websites, but it is not visitor
authentication; public media endpoints can still be requested directly. The
decorative media mask autoplays videos and rotates media even when a visitor's
device requests reduced motion.
