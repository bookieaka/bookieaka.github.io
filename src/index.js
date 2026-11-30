import { fetchDriveMedia, getDriveMedia } from "./drive-media.js";

const requestHeaders = "Range";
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
        "access-control-allow-headers": requestHeaders,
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

function driveResponseHeaders(origin, file, upstream) {
    const headers = new Headers({
        ...corsResponseHeaders(origin),
        "accept-ranges": upstream.headers.get("accept-ranges") || "bytes",
        "cache-control": "public, max-age=3600",
        "content-disposition": "inline",
        "content-type": upstream.headers.get("content-type") || file.mimeType,
        "x-content-type-options": "nosniff"
    });

    for (const name of ["content-length", "content-range", "etag", "last-modified"]) {
        const value = upstream.headers.get(name);
        if (value) headers.set(name, value);
    }

    return headers;
}

function metadataHeaders(origin, file) {
    const headers = new Headers({
        ...corsResponseHeaders(origin),
        "accept-ranges": "bytes",
        "cache-control": "public, max-age=3600",
        "content-disposition": "inline",
        "content-type": file.mimeType,
        "x-content-type-options": "nosniff"
    });
    if (file.size) headers.set("content-length", file.size);
    return headers;
}

async function getMediaList(env, origin, method) {
    try {
        return jsonResponse(await getDriveMedia(env.DRIVE_API_KEY), method, corsResponseHeaders(origin));
    } catch (error) {
        console.error("Portfolio media listing failed:", error);
        return textResponse(
            env.DRIVE_API_KEY ? 502 : 503,
            "Unable to list portfolio media from Google Drive.",
            corsResponseHeaders(origin)
        );
    }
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

        if (isMediaList) return getMediaList(env, origin, request.method);
        if (!env.DRIVE_API_KEY) {
            return textResponse(503, "The DRIVE_API_KEY secret is not configured.", headers);
        }

        let files;
        try {
            files = await getDriveMedia(env.DRIVE_API_KEY);
        } catch (error) {
            console.error("Portfolio media lookup failed:", error);
            return textResponse(502, "Unable to look up portfolio media in Google Drive.", headers);
        }

        const file = files.find(item => item.id === mediaMatch[1]);
        if (!file) return textResponse(404, "Media not found in the Google Drive folder.", headers);

        if (request.method === "HEAD") {
            return new Response(null, { status: 200, headers: metadataHeaders(origin, file) });
        }

        let upstream;
        try {
            upstream = await fetchDriveMedia(
                file.id,
                env.DRIVE_API_KEY,
                request.headers.get("Range"),
                request.signal
            );
        } catch (error) {
            console.error(`Google Drive media request failed for ${file.name}:`, error);
            return textResponse(502, "Unable to retrieve media from Google Drive.", headers);
        }

        if (!upstream.ok) {
            const details = (await upstream.text()).slice(0, 1000);
            console.error(
                `Google Drive media request failed for ${file.name} with HTTP ${upstream.status}:`,
                details
            );
            return textResponse(
                upstream.status,
                `Google Drive could not provide this media (HTTP ${upstream.status}).`,
                headers
            );
        }

        return new Response(upstream.body, {
            status: upstream.status,
            headers: driveResponseHeaders(origin, file, upstream)
        });
    }
};
