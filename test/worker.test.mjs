import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";

const origin = "https://portfolio.example";
const mediaUrl = "/api/media/";
const imageId = "1j7LjVfIiJT7KiPRVRtFe3PpuCrGs7t8e";

function listingResponse(files, nextPageToken) {
    return new Response(JSON.stringify({ files, nextPageToken }), {
        headers: { "content-type": "application/json" }
    });
}

function driveFile(id = imageId, mimeType = "image/jpeg", name = "image.jpg", size = "1200") {
    return { id, mimeType, name, size };
}

function workerRequest(path, options = {}) {
    return new Request(`https://media.example${path}`, {
        ...options,
        headers: { Origin: origin, ...options.headers }
    });
}

test("lists supported Drive media across API pages and caches the result", async t => {
    let apiCalls = 0;
    t.mock.method(globalThis, "fetch", async (input, options) => {
        const url = new URL(input);
        assert.equal(new Headers(options.headers).get("X-Goog-Api-Key"), "list-test-key");
        apiCalls++;

        if (!url.searchParams.has("pageToken")) {
            return listingResponse([
                driveFile("photo-id", "image/jpeg", "photo.jpg"),
                driveFile("document-id", "application/pdf", "resume.pdf")
            ], "second-page");
        }

        assert.equal(url.searchParams.get("pageToken"), "second-page");
        return listingResponse([
            driveFile("video-id", "video/mp4", "reel.mp4", "2048"),
            driveFile("unnamed-image-id", "image/png", "")
        ]);
    });

    const request = () => worker.fetch(workerRequest("/api/media/list"), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "list-test-key"
    });
    const firstResponse = await request();
    const firstFiles = await firstResponse.json();
    const secondResponse = await request();
    const secondFiles = await secondResponse.json();

    assert.deepEqual(firstFiles.map(file => file.id), [
        "unnamed-image-id",
        "photo-id",
        "video-id"
    ]);
    assert.deepEqual(secondFiles.map(file => file.id), [
        "unnamed-image-id",
        "photo-id",
        "video-id"
    ]);
    assert.equal(firstResponse.headers.get("cache-control"), "public, max-age=300");
    assert.equal(firstResponse.headers.get("access-control-allow-origin"), origin);
    assert.equal(apiCalls, 2);
});

test("streams Drive byte ranges for video with CORS and inline media headers", async t => {
    let mediaRequest;
    t.mock.method(globalThis, "fetch", async (input, options) => {
        const url = new URL(input);
        if (!url.searchParams.has("alt")) {
            return listingResponse([driveFile("video-id", "video/mp4", "reel.mp4", "10")]);
        }

        mediaRequest = { url, headers: new Headers(options.headers) };
        return new Response("bytes", {
            status: 206,
            headers: {
                "accept-ranges": "bytes",
                "content-length": "5",
                "content-range": "bytes 0-4/10",
                "content-type": "video/mp4"
            }
        });
    });

    const response = await worker.fetch(workerRequest(`${mediaUrl}video-id`, {
        headers: { Range: "bytes=0-4" }
    }), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "range-test-key"
    });

    assert.equal(response.status, 206);
    assert.equal(await response.text(), "bytes");
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.equal(response.headers.get("content-range"), "bytes 0-4/10");
    assert.equal(response.headers.get("content-length"), "5");
    assert.equal(response.headers.get("content-type"), "video/mp4");
    assert.equal(response.headers.get("content-disposition"), "inline");
    assert.equal(mediaRequest.url.searchParams.get("alt"), "media");
    assert.equal(mediaRequest.headers.get("X-Goog-Api-Key"), "range-test-key");
    assert.equal(mediaRequest.headers.get("Range"), "bytes=0-4");
});

test("streams image bytes from Drive and allows browser caching", async t => {
    let mediaUrlRequested;
    t.mock.method(globalThis, "fetch", async input => {
        const url = new URL(input);
        if (!url.searchParams.has("alt")) {
            return listingResponse([driveFile()]);
        }

        mediaUrlRequested = url;
        return new Response("image bytes", {
            headers: { "content-type": "image/jpeg", "content-length": "11" }
        });
    });

    const response = await worker.fetch(workerRequest(`${mediaUrl}${imageId}`), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "image-test-key"
    });

    assert.equal(response.status, 200);
    assert.equal(await response.text(), "image bytes");
    assert.equal(mediaUrlRequested.searchParams.get("alt"), "media");
    assert.equal(response.headers.get("cache-control"), "public, max-age=3600");
    assert.equal(response.headers.get("accept-ranges"), "bytes");
});

test("serves HEAD metadata without downloading the media", async t => {
    let mediaDownloadRequested = false;
    t.mock.method(globalThis, "fetch", async input => {
        const url = new URL(input);
        if (!url.searchParams.has("alt")) {
            return listingResponse([driveFile(imageId, "image/jpeg", "image.jpg", "4096")]);
        }
        mediaDownloadRequested = true;
        return new Response("unexpected");
    });

    const response = await worker.fetch(workerRequest(`${mediaUrl}${imageId}`, {
        method: "HEAD"
    }), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "head-test-key"
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/jpeg");
    assert.equal(response.headers.get("content-length"), "4096");
    assert.equal(await response.text(), "");
    assert.equal(mediaDownloadRequested, false);
});

test("rejects unapproved origins and IDs outside the shared folder", async t => {
    let listCalls = 0;
    t.mock.method(globalThis, "fetch", async input => {
        listCalls++;
        const url = new URL(input);
        if (!url.searchParams.has("alt")) return listingResponse([]);
        assert.fail("An unknown file should not be downloaded.");
    });

    const rejectedOrigin = await worker.fetch(new Request(
        `https://media.example${mediaUrl}${imageId}`, {
            headers: { Origin: "https://untrusted.example" }
        }), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "origin-test-key"
    });
    const unknownFile = await worker.fetch(workerRequest(`${mediaUrl}unknown-file-id`), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "unknown-file-test-key"
    });

    assert.equal(rejectedOrigin.status, 403);
    assert.equal(unknownFile.status, 404);
    assert.equal(listCalls, 1);
});

test("answers list preflight without contacting Drive", async t => {
    t.mock.method(globalThis, "fetch", () => {
        assert.fail("Preflight should not fetch Drive.");
    });

    const response = await worker.fetch(workerRequest("/api/media/list", {
        method: "OPTIONS",
        headers: {
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "range"
        }
    }), { ALLOWED_ORIGINS: origin });

    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-methods"), "GET, HEAD, OPTIONS");
});

test("reports a missing API key without making an upstream request", async t => {
    t.mock.method(console, "error", () => {});
    t.mock.method(globalThis, "fetch", () => {
        assert.fail("Drive should not be fetched without an API key.");
    });

    const response = await worker.fetch(workerRequest("/api/media/list"), {
        ALLOWED_ORIGINS: origin
    });

    assert.equal(response.status, 503);
});

test("reports Drive quota errors with a CORS-readable response", async t => {
    let loggedDetails;
    t.mock.method(console, "error", (_message, details) => {
        loggedDetails = details;
    });
    t.mock.method(globalThis, "fetch", async input => {
        const url = new URL(input);
        if (!url.searchParams.has("alt")) return listingResponse([driveFile()]);
        return new Response(
            JSON.stringify({ error: { message: "downloadQuotaExceeded" } }),
            { status: 403, headers: { "content-type": "application/json" } }
        );
    });

    const response = await worker.fetch(workerRequest(`${mediaUrl}${imageId}`), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "quota-test-key"
    });

    assert.equal(response.status, 403);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.match(loggedDetails, /downloadQuotaExceeded/);
    assert.match(await response.text(), /HTTP 403/);
});

test("returns a gateway error when Drive cannot be reached", async t => {
    t.mock.method(console, "error", () => {});
    t.mock.method(globalThis, "fetch", async input => {
        const url = new URL(input);
        if (!url.searchParams.has("alt")) return listingResponse([driveFile()]);
        throw new Error("upstream unavailable");
    });

    const response = await worker.fetch(workerRequest(`${mediaUrl}${imageId}`), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "network-error-test-key"
    });

    assert.equal(response.status, 502);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
});
