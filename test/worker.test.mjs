import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";
import { fetchDriveMedia } from "../src/drive-media.js";

const origin = "https://portfolio.example";
const mediaUrl = "https://media.example/api/media/";
const imageId = "1j7LjVfIiJT7KiPRVRtFe3PpuCrGs7t8e";

function listingResponse(files, nextPageToken) {
    return new Response(JSON.stringify({ files, nextPageToken }), {
        headers: { "content-type": "application/json" }
    });
}

function driveFile(id = imageId, mimeType = "image/jpeg", name = "image.jpg") {
    return { id, mimeType, name, size: "1200" };
}

test("lists media through Drive API and streams range requests with CORS", async t => {
    let mediaRequest;
    let apiKeyHeader;
    t.mock.method(globalThis, "fetch", async (input, options) => {
        const url = new URL(input);
        if (url.hostname === "www.googleapis.com") {
            apiKeyHeader = new Headers(options.headers).get("X-Goog-Api-Key");
            assert.match(url.searchParams.get("q"), /'1uuPAu1JE8tx8qPM8a_1k0I7XsWHj-yFP' in parents/);
            return listingResponse([driveFile()]);
        }

        mediaRequest = { url: String(url), options };
        return new Response("bytes", {
            status: 206,
            headers: {
                "accept-ranges": "bytes",
                "content-range": "bytes 0-4/10",
                "content-type": "image/jpeg"
            }
        });
    });

    const response = await worker.fetch(new Request(`${mediaUrl}${imageId}`, {
        headers: { Origin: origin, Range: "bytes=0-4" }
    }), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "range-test-key"
    });

    assert.equal(response.status, 206);
    assert.equal(await response.text(), "bytes");
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.equal(response.headers.get("content-range"), "bytes 0-4/10");
    assert.equal(apiKeyHeader, "range-test-key");
    assert.equal(mediaRequest.options.headers.get("Range"), "bytes=0-4");
    assert.match(mediaRequest.url, /drive\.google\.com\/uc\?export=download&id=/);
});

test("lists supported media across Drive API pages and caches the result", async t => {
    const calls = [];
    t.mock.method(globalThis, "fetch", async (input, options) => {
        const url = new URL(input);
        calls.push(url);
        assert.equal(new Headers(options.headers).get("X-Goog-Api-Key"), "pagination-test-key");

        if (!url.searchParams.has("pageToken")) {
            return listingResponse([
                driveFile("photo-id", "image/jpeg", "photo.jpg"),
                driveFile("document-id", "application/pdf", "resume.pdf")
            ], "second-page");
        }

        assert.equal(url.searchParams.get("pageToken"), "second-page");
        return listingResponse([
            driveFile("video-id", "video/mp4", "reel.mp4"),
            driveFile("unnamed-image-id", "image/png", "")
        ]);
    });

    const request = () => worker.fetch(new Request("https://media.example/api/media/list", {
        headers: { Origin: origin }
    }), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "pagination-test-key"
    });

    const firstResponse = await request();
    const firstFiles = await firstResponse.json();
    const secondResponse = await request();
    await secondResponse.json();

    assert.deepEqual(firstFiles.map(file => file.id), ["unnamed-image-id", "photo-id", "video-id"]);
    assert.equal(firstResponse.headers.get("cache-control"), "public, max-age=300");
    assert.equal(calls.length, 2);
});

test("rejects unapproved origins and IDs outside the shared folder", async t => {
    let listCalls = 0;
    t.mock.method(globalThis, "fetch", async () => {
        listCalls++;
        return listingResponse([]);
    });

    const rejectedOrigin = await worker.fetch(new Request(`${mediaUrl}${imageId}`, {
        headers: { Origin: "https://untrusted.example" }
    }), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "allowlist-test-key"
    });
    const unknownFile = await worker.fetch(new Request(`${mediaUrl}unknown-file-id`, {
        headers: { Origin: origin }
    }), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "allowlist-test-key"
    });

    assert.equal(rejectedOrigin.status, 403);
    assert.equal(unknownFile.status, 404);
    assert.equal(listCalls, 1);
});

test("answers list preflight without contacting Drive", async t => {
    t.mock.method(globalThis, "fetch", () => {
        assert.fail("Preflight should not fetch Drive");
    });

    const response = await worker.fetch(new Request("https://media.example/api/media/list", {
        method: "OPTIONS",
        headers: {
            Origin: origin,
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
        assert.fail("Drive should not be fetched without an API key");
    });

    const response = await worker.fetch(new Request("https://media.example/api/media/list", {
        headers: { Origin: origin }
    }), { ALLOWED_ORIGINS: origin });

    assert.equal(response.status, 503);
});

test("logs Google API rejection details without returning them to the browser", async t => {
    let loggedError;
    t.mock.method(console, "error", (_message, error) => {
        loggedError = error;
    });
    t.mock.method(globalThis, "fetch", async () => new Response(
        JSON.stringify({ error: { message: "API key is invalid" } }),
        { status: 403, headers: { "content-type": "application/json" } }
    ));

    const response = await worker.fetch(new Request("https://media.example/api/media/list", {
        headers: { Origin: origin }
    }), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "rejected-key"
    });

    assert.equal(response.status, 502);
    assert.match(loggedError.message, /HTTP 403/);
    assert.match(loggedError.message, /API key is invalid/);
    assert.doesNotMatch(await response.text(), /API key is invalid/);
});

test("completes Google's virus-scan confirmation for large video ranges", async t => {
    const fileId = "large-video-id";
    let confirmedRequest;
    t.mock.method(globalThis, "fetch", async (input, options) => {
        const url = new URL(input);
        if (url.hostname === "drive.google.com") {
            assert.equal(options.headers.get("Range"), "bytes=0-1");
            return new Response(
                `<form id="download-form" action="https://drive.usercontent.google.com/download">` +
                `<input type="hidden" name="id" value="${fileId}">` +
                `<input type="hidden" name="export" value="download">` +
                `<input type="hidden" name="confirm" value="t">` +
                `<input type="hidden" name="uuid" value="confirmation-token"></form>`,
                { headers: { "content-type": "text/html; charset=utf-8" } }
            );
        }

        confirmedRequest = { url, options };
        return new Response("ok", {
            status: 206,
            headers: {
                "content-range": "bytes 0-1/429523921",
                "content-type": "video/mp4"
            }
        });
    });

    const response = await fetchDriveMedia(fileId, {
        method: "GET",
        range: "bytes=0-1"
    });

    assert.equal(response.status, 206);
    assert.equal(confirmedRequest.url.hostname, "drive.usercontent.google.com");
    assert.equal(confirmedRequest.url.searchParams.get("confirm"), "t");
    assert.equal(confirmedRequest.url.searchParams.get("uuid"), "confirmation-token");
    assert.equal(confirmedRequest.options.headers.get("Range"), "bytes=0-1");
});

test("returns a gateway error when Drive cannot be reached", async t => {
    t.mock.method(console, "error", () => {});
    t.mock.method(globalThis, "fetch", async input => {
        if (new URL(input).hostname === "www.googleapis.com") {
            return listingResponse([driveFile()]);
        }
        throw new Error("upstream unavailable");
    });

    const response = await worker.fetch(new Request(`${mediaUrl}${imageId}`, {
        headers: { Origin: origin }
    }), {
        ALLOWED_ORIGINS: origin,
        DRIVE_API_KEY: "upstream-error-test-key"
    });

    assert.equal(response.status, 502);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
});
