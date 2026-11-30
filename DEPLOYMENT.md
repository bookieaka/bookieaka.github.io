# GitHub Pages and Google Drive media

GitHub Pages hosts the site. The Cloudflare Worker reads the public Drive
folder's catalog and streams image/video bytes from Drive, including byte-range
requests for video playback.

## 1. Configure the Google Drive folder

1. Keep the portfolio media files in the configured Drive folder.
2. Share the folder so that **Anyone with the link** can view its files.
3. Enable the Google Drive API in Google Cloud Console and create an API key
   restricted to that API. The Worker uses the key; it is not placed in the
   website code.
4. Save the key as a Worker secret from the project directory:

   ```powershell
   wrangler secret put DRIVE_API_KEY
   ```

If Drive reports that a file's download quota has been exceeded, the Worker
cannot bypass that limit. Wait for Drive to restore access; the site will work
again once Drive permits downloads.

## 2. Deploy the media Worker

The Pages origin `https://bookieaka.github.io` and local origins on ports 3000
and 8787 are allowed in `wrangler.toml`. Add any custom site origin to
`ALLOWED_ORIGINS`, then deploy from the project directory:

```powershell
wrangler deploy
```

The `media-proxy-url` meta tags in `index.html` and `portfolio.html` should
point to the deployed Worker URL without a trailing slash. The Worker must
have the `DRIVE_API_KEY` secret set.

## 3. Publish and test the site

Push the project to the `main` branch. In **Settings → Pages**, choose
**GitHub Actions** as the deployment source, then wait for **Deploy static
site to GitHub Pages** to finish. The workflow publishes both pages and their
required stylesheets and scripts.

For local preview, do not open an HTML file directly with `file://`; the Worker
rejects that opaque origin. Start the local server and browse to its HTTP URL:

```powershell
node .\server.mjs
```

Open `http://localhost:3000`. If the page's media proxy URL is empty, the local
server forwards `/api/media/` requests to the deployed Worker.

## Media loading behavior

- The home page starts with a small image when one is available and favors
  media under 25 MiB as it rotates, so a large video is less likely to delay
  the initial display.
- Portfolio thumbnails load lazily as they approach the carousel viewport.
  Video previews are muted; selecting a video opens the audio-capable player.
- The Worker forwards `Range` requests to Drive for video playback and tells
  browsers to cache media responses for one hour.

Google Drive's per-file download quota still applies. Browser caching and
smaller media can reduce repeat downloads, but they cannot guarantee that
Google will not throttle a popular file.
