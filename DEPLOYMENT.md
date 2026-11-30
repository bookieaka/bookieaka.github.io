# GitHub Pages and Cloudflare R2 media

GitHub Pages hosts the site. The Cloudflare Worker reads the media catalog from
the `portfolio` R2 bucket and streams images and videos from that bucket. The
site no longer needs Google Drive or a Drive API key.

## 1. Upload media to R2

The Worker binding in `wrangler.toml` expects the existing bucket named
`portfolio`. Upload supported image and video files (`avif`, `gif`, `jpeg`,
`jpg`, `m4v`, `mov`, `mp4`, `ogv`, `png`, `webm`, and `webp`) to that bucket.
Files may be placed in folders; the Worker lists their basenames and keeps
their full object keys for playback.

For bulk uploads and large video files, use `rclone` with a Cloudflare R2 S3
remote named `r2`. Create an R2 API token with object read/write access for
this bucket. Configure the S3 remote with the Cloudflare provider and endpoint
`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. Keep the credentials out of
the repository. Copy a local folder containing only these portfolio assets:

```powershell
rclone copy "D:\path\to\portfolio-media" "r2:portfolio" --transfers 2 --s3-upload-cutoff 100M --s3-chunk-size 64M --progress
```

The copy preserves object names, which the Worker uses to identify media. Do
not delete the Drive originals until the upload is complete and you have
verified the R2 object count and playback.

## 2. Deploy the media Worker

The `PORTFOLIO_MEDIA` binding in `wrangler.toml` points to the `portfolio`
bucket. No Google Drive API key or secret is required. The Pages origin
`https://bookieaka.github.io` and local origins on ports 3000 and 8787 are
already allowed. Add any custom site origin to `ALLOWED_ORIGINS`, then deploy:

```powershell
wrangler deploy
```

The existing `media-proxy-url` meta tags in `index.html` and `portfolio.html`
point to this Worker. The Worker builds its media list from the R2 bucket and
supports byte-range video playback.

## 3. Publish and test the site

Push the project to the `main` branch. In **Settings → Pages**, choose
**GitHub Actions** as the deployment source, then wait for **Deploy static
site to GitHub Pages** to finish.

For local preview, do not open an HTML file directly with `file://`; the Worker
rejects that opaque origin. Start the local server and browse to its HTTP URL:

```powershell
node .\server.mjs
```

Open `http://localhost:3000`. If the page's media proxy URL is empty, the local
server forwards `/api/media/` requests to the deployed Worker.

## Media behavior

- The home page starts with the alphabetically first named image and shuffles
  the remaining media as it rotates.
- Portfolio thumbnails load lazily as they approach the carousel viewport.
  Video previews are muted; selecting a video opens the audio-capable player.
- The Worker serves media with browser caching and forwards video byte ranges
  to R2 for seeking and playback.
