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
3. The workflow at `.github/workflows/pages.yml` publishes the home and
   portfolio pages, their stylesheets and media scripts, and the motto mask. It
   does not publish the local Node server or the Affinity design source files.
4. Wait for the **Deploy static site to GitHub Pages** workflow to finish. The
   site origin will look like `https://USERNAME.github.io` (or your custom
   domain). For a project site, the project name is a path after that origin;
   it is not part of the origin value used below.

## 2. Allow the Worker to list the shared Drive folder

The Worker now discovers media from the public folder automatically. It uses
the Google Drive API, so create a key without putting it in the site code:

1. In Google Cloud Console, create or select a project and enable the **Google
   Drive API**.
2. Create an API key under **APIs & Services → Credentials**. Restrict the key
   to the Google Drive API. Do not use website/referrer restrictions; requests
   are made by the Cloudflare Worker, not by the browser.
3. Keep the folder shared so anyone with its link can view its files.

Install Node.js and Wrangler, then sign in to Cloudflare:

```powershell
npm install --global wrangler
wrangler login
```

From the project directory, save the key as a Cloudflare secret. Wrangler
prompts for the value; do not commit the key to GitHub:

```powershell
wrangler secret put DRIVE_API_KEY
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

The Node server also needs the Google API key in its environment. In PowerShell,
enter it at the prompt and then start the server:

```powershell
$env:DRIVE_API_KEY = Read-Host "Google Drive API key"
node .\server.mjs
```

Open `http://localhost:3000`.

## Media access and maintenance

The Worker discovers supported image and video files directly inside the
configured shared folder; it does not scan subfolders or your entire Drive.
New uploads appear after the Worker list cache expires (up to five minutes) and
the page is refreshed. There is no file-size filter; very large videos may take
longer to load. For faster startup and broader browser support, encode videos as
MP4 with H.264 video and AAC audio, keep resolution and bitrate appropriate for
the page, and move the MP4's metadata (`moov` atom) to the beginning of the file
(often called “fast start” or “web optimized”). The Worker streams media through
the Drive API and forwards byte-range requests for video playback.

All discovered media must be accessible to anyone with the link and is public
to site visitors; the proxy does not make it private. The origin check protects
browser access from other websites, but it is not visitor authentication;
public media endpoints can still be requested directly. The decorative media
mask autoplays videos and rotates media even when a visitor's device requests
reduced motion. A video is only shown after playback actually starts; videos
that cannot play are skipped instead of leaving their first frame on screen.
