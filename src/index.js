import { fetchDriveMedia, getDriveMedia } from "./drive-media.js";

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

function jsonResponse(files, method, headers) {
    const body = JSON.stringify(files);
    return new Response(method === "HEAD" ? null : body, {
        status: 200,
        headers: {
            ...headers,
            "content-type": "application/json; charset=utf-8",
            "content-length": new TextEncoder().encode(body).length.toString(),
            "cache-control": "public, max-age=300"
        }
    });
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const isMediaList = url.pathname === "/api/media/list";
        const mediaMatch = url.pathname.match(/^\/api\/media\/([A-Za-z0-9_-]+)$/);
        if (!isMediaList && !mediaMatch) return textResponse(404, "Not found.");

        const origin = request.headers.get("Origin");
        if (!origin || !allowedOrigins(env).has(origin)) {
            return textResponse(403, "Origin not allowed.", { vary: "Origin" });
        }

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

        let files;
        try {
            files = await getDriveMedia(env.DRIVE_API_KEY);
        } catch (error) {
            console.error("Google Drive listing failed:", error);
            return textResponse(
                env.DRIVE_API_KEY ? 502 : 503,
                "Unable to list Drive media. Check the Worker DRIVE_API_KEY secret.",
                headers
            );
        }

        if (isMediaList) return jsonResponse(files, request.method, headers);

        const fileId = mediaMatch[1];
        if (!files.some(file => file.id === fileId)) {
            return textResponse(404, "Media not found in the configured Drive folder.", headers);
        }

        let upstream;
        try {
            upstream = await fetchDriveMedia(fileId, {
                apiKey: env.DRIVE_API_KEY,
                method: request.method,
                range: request.headers.get("Range"),
                signal: request.signal
            });
        } catch (error) {
            console.error("Google Drive media request failed:", error);
            return textResponse(502, "Unable to retrieve Drive media.", headers);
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
