const mediaTypes = new Map([
    [".avif", "image/avif"],
    [".gif", "image/gif"],
    [".jpeg", "image/jpeg"],
    [".jpg", "image/jpeg"],
    [".m4v", "video/mp4"],
    [".mov", "video/quicktime"],
    [".mp4", "video/mp4"],
    [".ogv", "video/ogg"],
    [".png", "image/png"],
    [".webm", "video/webm"],
    [".webp", "image/webp"]
]);

const exposedHeaders = [
    "Accept-Ranges",
    "Content-Length",
    "Content-Range",
    "Content-Type",
    "ETag",
    "Last-Modified"
].join(", ");

function mediaTypeFor(key) {
    const fileName = key.split("/").pop() || "";
    const extension = fileName.match(/\.[^.]+$/)?.[0].toLowerCase();
    return mediaTypes.get(extension) || "";
}

function displayNameFor(key) {
    return key.split("/").pop() || key;
}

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
        "access-control-allow-headers": "Range",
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

async function listMedia(bucket) {
    const files = [];
    let cursor;

    do {
        const page = await bucket.list({
            limit: 1000,
            ...(cursor ? { cursor } : {})
        });

        for (const object of page.objects) {
            const mimeType = mediaTypeFor(object.key);
            if (!mimeType) continue;

            files.push({
                id: object.key,
                name: displayNameFor(object.key),
                mimeType,
                size: String(object.size)
            });
        }

        if (!page.truncated) break;
        if (!page.cursor) throw new Error("R2 returned a truncated listing without a cursor.");
        cursor = page.cursor;
    } while (true);

    return files.sort((left, right) => left.name.localeCompare(right.name));
}

function mediaResponseHeaders(origin, mimeType, object) {
    const headers = new Headers({
        ...corsResponseHeaders(origin),
        "accept-ranges": "bytes",
        "cache-control": "public, max-age=3600",
        "content-disposition": "inline",
        "content-type": mimeType,
        "x-content-type-options": "nosniff"
    });

    if (object.httpEtag) headers.set("etag", object.httpEtag);
    if (object.uploaded) headers.set("last-modified", object.uploaded.toUTCString());

    if (object.range) {
        const offset = object.range.offset ??
            Math.max(0, object.size - (object.range.suffix ?? object.size));
        const length = object.range.length ?? object.range.suffix ?? object.size - offset;
        headers.set("content-length", String(length));
        headers.set("content-range", `bytes ${offset}-${offset + length - 1}/${object.size}`);
    } else if (object.size !== undefined) {
        headers.set("content-length", String(object.size));
    }

    return headers;
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const isMediaList = url.pathname === "/api/media/list";
        const mediaMatch = url.pathname.match(/^\/api\/media\/(.+)$/);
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

        const bucket = env.PORTFOLIO_MEDIA;
        if (!bucket) {
            return textResponse(503, "The PORTFOLIO_MEDIA R2 bucket is not configured.", headers);
        }

        if (isMediaList) {
            try {
                return jsonResponse(await listMedia(bucket), request.method, headers);
            } catch (error) {
                console.error("R2 media listing failed:", error);
                return textResponse(502, "Unable to list media from the R2 bucket.", headers);
            }
        }

        let key;
        try {
            key = decodeURIComponent(mediaMatch[1]);
        } catch {
            return textResponse(400, "Invalid media key.", headers);
        }

        const mimeType = mediaTypeFor(key);
        if (!mimeType) return textResponse(404, "Media not found.", headers);

        let object;
        try {
            object = request.method === "HEAD"
                ? await bucket.head(key)
                : await bucket.get(
                    key,
                    request.headers.has("Range") ? { range: request.headers } : undefined
                );
        } catch (error) {
            console.error(`R2 media request failed for ${key}:`, error);
            return textResponse(502, "Unable to retrieve media from the R2 bucket.", headers);
        }

        if (!object) return textResponse(404, "Media not found in the R2 bucket.", headers);

        if (request.method === "GET" && request.headers.has("Range") && !object.range) {
            return textResponse(416, "The requested byte range is not available.", {
                ...headers,
                "content-range": `bytes */${object.size}`
            });
        }

        return new Response(request.method === "HEAD" ? null : object.body, {
            status: object.range ? 206 : 200,
            headers: mediaResponseHeaders(origin, mimeType, object)
        });
    }
};
