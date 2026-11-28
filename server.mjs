import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)));
const port = Number(process.env.PORT) || 3000;

const mediaFiles = new Map([
    ["1j7LjVfIiJT7KiPRVRtFe3PpuCrGs7t8e", "2019_Piggy.jpg"],
    ["1-kOqHYqvP6QgikuBM8-WzhRN2ZtwgkYs", "2021_xmastree.gif"],
    ["1-iuOfVuLV41CK32hZ4W1Czprj47VEkun", "2022_GoTiger.gif"],
    ["161FoiDA9khlM0NzRFy2Du0R3n3zu1Iap", "2023_YoRabbit.png"],
    ["1OKRcaFZgrKp_YuOh2gc3JP-q-y6rTjYd", "2024_Dragon.mp4"],
    ["1-IR0egeMS98Q5rs8YLg-bwgARk8_c2xJ", "2025_FunnySnake.mp4"],
    ["1pn06MCh4jMoE0SWXjILClO2euWg-hHC9", "BKK.jpg"],
    ["1-Pkosxl4xsrmMOfyOx5V5P8MfL5S2oS4", "BooKieaka_Profile2024.png"],
    ["1WPLvtMiFFSxYzWt0N-fBB0gffYxTa7te", "BW2018-04edit.mp4"],
    ["1T7yzW2n7TKwMR23U4NHnWG1bBNZltGog", "DDLogo.mp4"],
    ["1ikiSKs3PHh5FKklrwupRwEtymkav9jKK", "DMHT FinalShot.mp4"],
    ["1N4jAitpY01VUNcLRWg5gtrVm_E71OgYm", "Elder_02.mp4"],
    ["1w0t16l2x2pGuYV7XiuRvOEbON4YiTMoa", "FOX_songran_Master.mp4"],
    ["1rXBzQW59WaSx2zhyc4ivjJhu96OHM1Ez", "Graph05.mp4"],
    ["1-VTARWvoXyhbTc-KA1A4uS9UZ3hZmy6N", "HMBhumibol.png"],
    ["1SwrdAqX8cA5rDen4sHkOYF-2xYiySYBG", "ItDemoReel.mp4"],
    ["1rA-b2mOB-4gi7Lwu7VD0-VRYdTnbQJ3K", "JD_Short_Master.mp4"],
    ["1jn_XzGhDGqqlERY3fnEXmRN_IheqQPUT", "JG40_CG.mp4"],
    ["108shJJkJrPWwUy0biKT0Hv1KYdG5E9Ri", "KC_Open.mp4"],
    ["1ALuduf01Dj99cTpMB4XKBhEJOmiFdLP4", "Map25d.mp4"],
    ["1eT-AkxpCqWehuC167XsqLsmFzGROHnrV", "MasterCorruption_2.mp4"],
    ["1DfvfoW0JWgWQNJQqqMDLDx82hVrRksYc", "Muscle shooting soccer SIDE on alpha channel.mp4"]
]);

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

async function streamMedia(request, response, fileId) {
    const filename = mediaFiles.get(fileId);
    if (!filename) {
        sendText(response, 404, "Media not found.");
        return;
    }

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

    const headers = {};
    if (request.headers.range) headers.range = request.headers.range;

    const upstream = await fetch(
        `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
        { method: request.method, headers, signal: controller.signal }
    );

    response.statusCode = upstream.status;
    response.setHeader(
        "content-type",
        upstream.headers.get("content-type") || mimeTypes.get(extname(filename)) || "application/octet-stream"
    );
    response.setHeader("content-disposition", "inline");
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("cache-control", "public, max-age=300");

    for (const header of ["accept-ranges", "content-length", "content-range", "etag", "last-modified"]) {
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

        const mediaMatch = pathname.match(/^\/api\/media\/([A-Za-z0-9_-]+)$/);
        if (mediaMatch) {
            await streamMedia(request, response, mediaMatch[1]);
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
