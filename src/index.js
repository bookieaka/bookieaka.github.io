const mediaIds = new Set([
    "1j7LjVfIiJT7KiPRVRtFe3PpuCrGs7t8e",
    "1-kOqHYqvP6QgikuBM8-WzhRN2ZtwgkYs",
    "1-iuOfVuLV41CK32hZ4W1Czprj47VEkun",
    "161FoiDA9khlM0NzRFy2Du0R3n3zu1Iap",
    "1OKRcaFZgrKp_YuOh2gc3JP-q-y6rTjYd",
    "1-IR0egeMS98Q5rs8YLg-bwgARk8_c2xJ",
    "1pn06MCh4jMoE0SWXjILClO2euWg-hHC9",
    "1-Pkosxl4xsrmMOfyOx5V5P8MfL5S2oS4",
    "1WPLvtMiFFSxYzWt0N-fBB0gffYxTa7te",
    "1T7yzW2n7TKwMR23U4NHnWG1bBNZltGog",
    "1ikiSKs3PHh5FKklrwupRwEtymkav9jKK",
    "1N4jAitpY01VUNcLRWg5gtrVm_E71OgYm",
    "1w0t16l2x2pGuYV7XiuRvOEbON4YiTMoa",
    "1rXBzQW59WaSx2zhyc4ivjJhu96OHM1Ez",
    "1-VTARWvoXyhbTc-KA1A4uS9UZ3hZmy6N",
    "1SwrdAqX8cA5rDen4sHkOYF-2xYiySYBG",
    "1rA-b2mOB-4gi7Lwu7VD0-VRYdTnbQJ3K",
    "1jn_XzGhDGqqlERY3fnEXmRN_IheqQPUT",
    "108shJJkJrPWwUy0biKT0Hv1KYdG5E9Ri",
    "1ALuduf01Dj99cTpMB4XKBhEJOmiFdLP4",
    "1eT-AkxpCqWehuC167XsqLsmFzGROHnrV",
    "1DfvfoW0JWgWQNJQqqMDLDx82hVrRksYc"
]);

const corsHeaders = "Range";
const exposedHeaders = [
    "Accept-Ranges",
    "Content-Length",
    "Content-Range",
    "Content-Type",
    "ETag",
    "Last-Modified"
].join(", ");

function allowedOrigins(env) {
    return new Set(
        (env.ALLOWED_ORIGINS || "")
            .split(",")
            .map(origin => origin.trim())
            .filter(Boolean)
    );
}

function corsResponseHeaders(origin) {
    return {
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "GET, HEAD, OPTIONS",
        "access-control-allow-headers": corsHeaders,
        "access-control-expose-headers": exposedHeaders,
        "access-control-max-age": "86400",
        "vary": "Origin"
    };
}

function textResponse(status, message, headers = {}) {
    return new Response(message, {
        status,
        headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "no-store",
            ...headers
        }
    });
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const match = url.pathname.match(/^\/api\/media\/([A-Za-z0-9_-]+)$/);
        if (!match) return textResponse(404, "Not found.");

        const origin = request.headers.get("Origin");
        const origins = allowedOrigins(env);
        if (!origin || !origins.has(origin)) {
            return textResponse(403, "Origin not allowed.", { vary: "Origin" });
        }

        const fileId = match[1];
        if (!mediaIds.has(fileId)) return textResponse(404, "Media not found.");

        const headers = corsResponseHeaders(origin);
        if (request.method === "OPTIONS") {
            return new Response(null, { status: 204, headers });
        }

        if (request.method !== "GET" && request.method !== "HEAD") {
            return textResponse(405, "Method not allowed.", {
                ...headers,
                allow: "GET, HEAD, OPTIONS"
            });
        }

        const upstreamHeaders = new Headers();
        const range = request.headers.get("Range");
        if (range) upstreamHeaders.set("Range", range);

        let upstream;
        try {
            upstream = await fetch(
                `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
                {
                    method: request.method,
                    headers: upstreamHeaders,
                    redirect: "follow"
                }
            );
        } catch (error) {
            console.error("Google Drive request failed:", error);
            return textResponse(502, "Unable to retrieve media.", headers);
        }

        const responseHeaders = new Headers(headers);
        responseHeaders.set("content-disposition", "inline");
        responseHeaders.set("x-content-type-options", "nosniff");
        responseHeaders.set("cache-control", "public, max-age=300");

        for (const header of [
            "accept-ranges",
            "content-length",
            "content-range",
            "content-type",
            "etag",
            "last-modified"
        ]) {
            const value = upstream.headers.get(header);
            if (value) responseHeaders.set(header, value);
        }

        return new Response(request.method === "HEAD" ? null : upstream.body, {
            status: upstream.status,
            statusText: upstream.statusText,
            headers: responseHeaders
        });
    }
};
