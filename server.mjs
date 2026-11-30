import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)));
const port = Number(process.env.PORT) || 3000;
const mediaProxyUrl = (
    process.env.MEDIA_PROXY_URL ||
    "https://bookieaka-drive-media.landingpagemedia.workers.dev"
).replace(/\/+$/, "");

const mimeTypes = new Map([
    [".css", "text/css; charset=utf-8"],
    [".gif", "image/gif"],
    [".html", "text/html; charset=utf-8"],
    [".ico", "image/x-icon"],
    [".jpeg", "image/jpeg"],
    [".jpg", "image/jpeg"],
    [".js", "text/javascript; charset=utf-8"],
    [".mp4", "video/mp4"],
    [".png", "image/png"],
    [".svg", "image/svg+xml"]
]);

function sendText(response, status, message) {
    response.writeHead(status, {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store"
    });
    response.end(message);
}

async function proxyMedia(request, response, pathname) {
    if (request.method !== "GET" && request.method !== "HEAD") {
        response.setHeader("allow", "GET, HEAD");
        sendText(response, 405, "Method not allowed.");
        return;
    }

    const controller = new AbortController();
    const abortUpstream = () => controller.abort();
    request.on("aborted", abortUpstream);
    response.on("close", () => {
        if (!response.writableEnded) abortUpstream();
    });

    const headers = new Headers({ Origin: `http://localhost:${port}` });
    if (request.headers.range) headers.set("Range", request.headers.range);
    const upstream = await fetch(`${mediaProxyUrl}${pathname}`, {
        method: request.method,
        headers,
        signal: controller.signal
    });

    response.statusCode = upstream.status;
    for (const header of [
        "accept-ranges",
        "cache-control",
        "content-disposition",
        "content-length",
        "content-range",
        "content-type",
        "etag",
        "last-modified",
        "x-content-type-options"
    ]) {
        const value = upstream.headers.get(header);
        if (value) response.setHeader(header, value);
    }

    if (request.method === "HEAD" || !upstream.body) {
        response.end();
        return;
    }

    try {
        await pipeline(Readable.fromWeb(upstream.body), response);
    } catch (error) {
        if (controller.signal.aborted || error.code === "ERR_STREAM_PREMATURE_CLOSE") return;
        throw error;
    }
}

async function serveStatic(request, response, pathname) {
    const requestedPath = pathname === "/" ? "/index.html" : pathname;
    const filePath = resolve(root, `.${requestedPath}`);

    if (filePath !== root && !filePath.startsWith(`${root}${sep}`)) {
        sendText(response, 403, "Forbidden.");
        return;
    }

    if (filePath === resolve(root, "server.mjs")) {
        sendText(response, 404, "Not found.");
        return;
    }

    let contents;
    try {
        contents = await readFile(filePath);
    } catch (error) {
        if (error.code === "ENOENT" || error.code === "EISDIR") {
            sendText(response, 404, "Not found.");
            return;
        }
        throw error;
    }

    response.writeHead(200, {
        "content-type": mimeTypes.get(extname(filePath)) || "application/octet-stream",
        "content-length": contents.length,
        "cache-control": "no-cache"
    });
    if (request.method === "HEAD") response.end();
    else response.end(contents);
}

const server = createServer((request, response) => {
    void (async () => {
        const url = new URL(request.url, "http://localhost");
        let pathname;
        try {
            pathname = decodeURIComponent(url.pathname);
        } catch {
            sendText(response, 400, "Invalid URL.");
            return;
        }

        const mediaMatch = pathname.match(/^\/api\/media\/[A-Za-z0-9_-]+$/);
        if (pathname === "/api/media/list" || mediaMatch) {
            await proxyMedia(request, response, pathname);
            return;
        }

        if (request.method !== "GET" && request.method !== "HEAD") {
            response.setHeader("allow", "GET, HEAD");
            sendText(response, 405, "Method not allowed.");
            return;
        }

        await serveStatic(request, response, pathname);
    })().catch(error => {
        if (request.aborted || response.destroyed || response.writableEnded) return;
        console.error("Request failed:", error);
        if (!response.headersSent) sendText(response, 502, "Unable to complete the request.");
        else response.destroy(error);
    });
});

server.listen(port, process.env.HOST || "0.0.0.0", () => {
    console.log(`Landing page available at http://localhost:${port}`);
});
