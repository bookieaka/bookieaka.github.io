import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";

const origin = "https://portfolio.example";
const allowedEnv = { ALLOWED_ORIGINS: origin };
const mediaUrl = "https://media.example/api/media/1j7LjVfIiJT7KiPRVRtFe3PpuCrGs7t8e";

test("forwards byte ranges and streams Drive responses with CORS headers", async t => {
    let upstreamRequest;
    t.mock.method(globalThis, "fetch", async (url, options) => {
        upstreamRequest = { url: String(url), options };
        return new Response("bytes", {
            status: 206,
            headers: {
                "accept-ranges": "bytes",
                "content-range": "bytes 0-4/10",
                "content-type": "video/mp4"
            }
        });
    });

    const response = await worker.fetch(new Request(mediaUrl, {
        headers: { Origin: origin, Range: "bytes=0-4" }
    }), allowedEnv);

    assert.equal(response.status, 206);
    assert.equal(await response.text(), "bytes");
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.equal(response.headers.get("content-range"), "bytes 0-4/10");
    assert.equal(upstreamRequest.options.headers.get("Range"), "bytes=0-4");
    assert.match(upstreamRequest.url, /drive\.google\.com\/uc\?export=download&id=/);
});

test("rejects unapproved origins and unknown file IDs without fetching Drive", async t => {
    t.mock.method(globalThis, "fetch", () => {
        assert.fail("Drive should not be fetched for rejected requests");
    });

    const originResponse = await worker.fetch(new Request(mediaUrl, {
        headers: { Origin: "https://untrusted.example" }
    }), allowedEnv);
    const fileResponse = await worker.fetch(new Request(
        "https://media.example/api/media/not-allowlisted",
        { headers: { Origin: origin } }
    ), allowedEnv);

    assert.equal(originResponse.status, 403);
    assert.equal(fileResponse.status, 404);
});

test("answers allowed preflight requests without contacting Drive", async t => {
    t.mock.method(globalThis, "fetch", () => {
        assert.fail("Preflight should not fetch Drive");
    });

    const response = await worker.fetch(new Request(mediaUrl, {
        method: "OPTIONS",
        headers: {
            Origin: origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "range"
        }
    }), allowedEnv);

    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-methods"), "GET, HEAD, OPTIONS");
    assert.equal(response.headers.get("access-control-allow-headers"), "Range");
});

test("returns a gateway error when Drive cannot be reached", async t => {
    t.mock.method(console, "error", () => {});
    t.mock.method(globalThis, "fetch", async () => {
        throw new Error("upstream unavailable");
    });

    const response = await worker.fetch(new Request(mediaUrl, {
        headers: { Origin: origin }
    }), allowedEnv);

    assert.equal(response.status, 502);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
});
