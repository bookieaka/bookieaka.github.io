import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";

const origin = "https://portfolio.example";
const mediaUrl = "/api/media/";

function workerRequest(path, options = {}) {
    return new Request(`https://media.example${path}`, {
        ...options,
        headers: { Origin: origin, ...options.headers }
    });
}

function mediaBucket(files, options = {}) {
    const objects = new Map(files.map(file => [file.key, {
        key: file.key,
        size: file.size ?? 10,
        httpEtag: '"media-etag"',
        uploaded: new Date("2026-01-01T00:00:00Z"),
        body: new Response(file.body ?? "bytes").body,
        range: file.range
    }]));

    return {
        calls: [],
        async list(parameters = {}) {
            this.calls.push({ method: "list", parameters });
            if (options.listError) throw options.listError;
            return options.list
                ? options.list(parameters)
                : { objects: [...objects.values()], truncated: false };
        },
        async get(key, parameters) {
            this.calls.push({ method: "get", key, parameters });
            if (options.getError) throw options.getError;
            return objects.get(key) || null;
        },
        async head(key) {
            this.calls.push({ method: "head", key });
            if (options.headError) throw options.headError;
            const object = objects.get(key);
            if (!object) return null;
            const { body, range, ...metadata } = object;
            return metadata;
        }
    };
}

test("lists supported R2 media across pages in alphabetical order", async () => {
    const calls = [];
    const bucket = mediaBucket([], {
        list(parameters) {
            calls.push(parameters);
            if (!parameters.cursor) {
                return {
                    objects: [
                        { key: "folder/zebra.mp4", size: 20 },
                        { key: "notes.txt", size: 30 }
                    ],
                    truncated: true,
                    cursor: "second-page"
                };
            }
            return {
                objects: [
                    { key: "apple photo.jpg", size: 10 },
                    { key: "folder/animation.gif", size: 40 }
                ],
                truncated: false
            };
        }
    });

    const response = await worker.fetch(workerRequest("/api/media/list"), {
        ALLOWED_ORIGINS: origin,
        PORTFOLIO_MEDIA: bucket
    });
    const files = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(files, [
        { id: "folder/animation.gif", name: "animation.gif", mimeType: "image/gif", size: "40" },
        { id: "apple photo.jpg", name: "apple photo.jpg", mimeType: "image/jpeg", size: "10" },
        { id: "folder/zebra.mp4", name: "zebra.mp4", mimeType: "video/mp4", size: "20" }
    ]);
    assert.deepEqual(calls.map(call => call.cursor), [undefined, "second-page"]);
    assert.equal(response.headers.get("cache-control"), "public, max-age=300");
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
});

test("streams video byte ranges from R2 and handles encoded object keys", async () => {
    const key = "clips/my video.mp4";
    const bucket = mediaBucket([{
        key,
        size: 10,
        range: { offset: 0, length: 5 }
    }]);

    const response = await worker.fetch(workerRequest(
        `${mediaUrl}${encodeURIComponent(key)}`,
        { headers: { Range: "bytes=0-4" } }
    ), {
        ALLOWED_ORIGINS: origin,
        PORTFOLIO_MEDIA: bucket
    });

    assert.equal(response.status, 206);
    assert.equal(await response.text(), "bytes");
    assert.equal(response.headers.get("content-type"), "video/mp4");
    assert.equal(response.headers.get("content-range"), "bytes 0-4/10");
    assert.equal(response.headers.get("content-length"), "5");
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.equal(bucket.calls[0].key, key);
    assert.equal(bucket.calls[0].parameters.range.get("Range"), "bytes=0-4");
});

test("serves full image responses from R2 with browser caching headers", async () => {
    const bucket = mediaBucket([{
        key: "photo.webp",
        body: "image bytes",
        size: 11
    }]);
    const response = await worker.fetch(workerRequest(`${mediaUrl}photo.webp`), {
        ALLOWED_ORIGINS: origin,
        PORTFOLIO_MEDIA: bucket
    });

    assert.equal(response.status, 200);
    assert.equal(await response.text(), "image bytes");
    assert.equal(response.headers.get("content-type"), "image/webp");
    assert.equal(response.headers.get("content-length"), "11");
    assert.equal(response.headers.get("cache-control"), "public, max-age=3600");
    assert.equal(response.headers.get("accept-ranges"), "bytes");
});

test("serves HEAD metadata without a body", async () => {
    const bucket = mediaBucket([{ key: "image.jpg", size: 4096 }]);
    const response = await worker.fetch(workerRequest(`${mediaUrl}image.jpg`, {
        method: "HEAD"
    }), {
        ALLOWED_ORIGINS: origin,
        PORTFOLIO_MEDIA: bucket
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/jpeg");
    assert.equal(response.headers.get("content-length"), "4096");
    assert.equal(await response.text(), "");
    assert.deepEqual(bucket.calls.map(call => call.method), ["head"]);
});

test("returns 416 when R2 cannot satisfy a requested range", async () => {
    const bucket = mediaBucket([{ key: "clip.mp4", size: 10 }]);
    const response = await worker.fetch(workerRequest(`${mediaUrl}clip.mp4`, {
        headers: { Range: "bytes=50-60" }
    }), {
        ALLOWED_ORIGINS: origin,
        PORTFOLIO_MEDIA: bucket
    });

    assert.equal(response.status, 416);
    assert.equal(response.headers.get("content-range"), "bytes */10");
});

test("returns 404 for missing objects and unsupported file types", async () => {
    const bucket = mediaBucket([]);
    const missing = await worker.fetch(workerRequest(`${mediaUrl}missing.mp4`), {
        ALLOWED_ORIGINS: origin,
        PORTFOLIO_MEDIA: bucket
    });
    const unsupported = await worker.fetch(workerRequest(`${mediaUrl}notes.txt`), {
        ALLOWED_ORIGINS: origin,
        PORTFOLIO_MEDIA: bucket
    });

    assert.equal(missing.status, 404);
    assert.equal(unsupported.status, 404);
});

test("rejects unapproved origins and handles preflight without accessing R2", async () => {
    const bucket = mediaBucket([], {
        list() {
            assert.fail("Preflight should not list R2.");
        }
    });
    const rejected = await worker.fetch(new Request("https://media.example/api/media/list", {
        headers: { Origin: "https://untrusted.example" }
    }), {
        ALLOWED_ORIGINS: origin,
        PORTFOLIO_MEDIA: bucket
    });
    const preflight = await worker.fetch(workerRequest("/api/media/list", {
        method: "OPTIONS",
        headers: {
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "range"
        }
    }), { ALLOWED_ORIGINS: origin, PORTFOLIO_MEDIA: bucket });

    assert.equal(rejected.status, 403);
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-methods"), "GET, HEAD, OPTIONS");
});

test("reports a missing R2 binding", async () => {
    const response = await worker.fetch(workerRequest("/api/media/list"), {
        ALLOWED_ORIGINS: origin
    });

    assert.equal(response.status, 503);
    assert.match(await response.text(), /PORTFOLIO_MEDIA R2 bucket is not configured/);
});

test("reports R2 listing errors without hiding them in logs", async t => {
    const expectedError = new Error("R2 unavailable");
    let loggedError;
    t.mock.method(console, "error", (_message, error) => {
        loggedError = error;
    });
    const bucket = mediaBucket([], { listError: expectedError });
    const response = await worker.fetch(workerRequest("/api/media/list"), {
        ALLOWED_ORIGINS: origin,
        PORTFOLIO_MEDIA: bucket
    });

    assert.equal(response.status, 502);
    assert.equal(loggedError, expectedError);
});
