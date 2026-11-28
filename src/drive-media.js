const folderId = "1uuPAu1JE8tx8qPM8a_1k0I7XsWHj-yFP";
const cacheDuration = 5 * 60 * 1000;
const mediaCache = new Map();
const pendingLists = new Map();

const extensionTypes = new Map([
    [".avif", "image/avif"],
    [".gif", "image/gif"],
    [".jpeg", "image/jpeg"],
    [".jpg", "image/jpeg"],
    [".png", "image/png"],
    [".webp", "image/webp"],
    [".m4v", "video/mp4"],
    [".mov", "video/quicktime"],
    [".mp4", "video/mp4"],
    [".ogv", "video/ogg"],
    [".webm", "video/webm"]
]);

function mediaTypeFor(file) {
    const mimeType = file.mimeType?.toLowerCase() || "";
    if (mimeType.startsWith("image/") || mimeType.startsWith("video/")) return mimeType;

    const extension = file.name?.match(/\.[^.]+$/)?.[0].toLowerCase();
    return extensionTypes.get(extension) || "";
}

async function fetchMediaList(apiKey) {
    const files = [];
    let pageToken;

    do {
        const parameters = new URLSearchParams({
            q: `'${folderId}' in parents and trashed = false`,
            pageSize: "1000",
            fields: "nextPageToken,files(id,name,mimeType,size)",
            supportsAllDrives: "true",
            includeItemsFromAllDrives: "true"
        });
        if (pageToken) parameters.set("pageToken", pageToken);

        const response = await fetch(
            `https://www.googleapis.com/drive/v3/files?${parameters}`,
            { headers: { "X-Goog-Api-Key": apiKey } }
        );
        if (!response.ok) {
            const details = (await response.text()).slice(0, 1000);
            throw new Error(`Google Drive listing failed with HTTP ${response.status}: ${details}`);
        }

        const data = await response.json();
        if (!Array.isArray(data.files)) {
            throw new Error("Google Drive returned an invalid file listing.");
        }

        for (const file of data.files) {
            const mimeType = mediaTypeFor(file);
            if (!file.id || !mimeType) continue;

            files.push({
                id: file.id,
                name: file.name || "",
                mimeType,
                size: file.size || null
            });
        }

        pageToken = data.nextPageToken;
    } while (pageToken);

    return files.sort((left, right) => left.name.localeCompare(right.name));
}

export async function getDriveMedia(apiKey) {
    if (!apiKey) throw new Error("The DRIVE_API_KEY Cloudflare secret is not configured.");

    const cached = mediaCache.get(apiKey);
    if (cached && cached.expiresAt > Date.now()) return cached.files;

    let pending = pendingLists.get(apiKey);
    if (!pending) {
        pending = fetchMediaList(apiKey).then(files => {
            mediaCache.set(apiKey, { files, expiresAt: Date.now() + cacheDuration });
            return files;
        });
        pendingLists.set(apiKey, pending);
    }

    try {
        return await pending;
    } finally {
        if (pendingLists.get(apiKey) === pending) pendingLists.delete(apiKey);
    }
}

function formInputValue(html, name) {
    const inputPattern = new RegExp(
        `<input\\b(?=[^>]*\\bname=["']${name}["'])[^>]*>`,
        "i"
    );
    const input = html.match(inputPattern)?.[0];
    return input?.match(/\bvalue=["']([^"']*)["']/i)?.[1];
}

function largeFileConfirmationUrl(html, fileId) {
    const form = html.match(/<form\b(?=[^>]*\bid=["']download-form["'])[^>]*>/i)?.[0];
    const action = form?.match(/\baction=["']([^"']+)["']/i)?.[1];
    if (!action || formInputValue(html, "id") !== fileId) return null;

    let confirmationUrl;
    try {
        confirmationUrl = new URL(action);
    } catch {
        return null;
    }

    if (
        confirmationUrl.origin !== "https://drive.usercontent.google.com" ||
        confirmationUrl.pathname !== "/download"
    ) {
        return null;
    }

    for (const name of ["id", "export", "confirm", "uuid"]) {
        const value = formInputValue(html, name);
        if (value) confirmationUrl.searchParams.set(name, value);
    }

    confirmationUrl.searchParams.set("id", fileId);
    confirmationUrl.searchParams.set("export", "download");
    confirmationUrl.searchParams.set("confirm", "t");
    return confirmationUrl;
}

export async function fetchDriveMedia(fileId, { method, range, signal }) {
    const headers = new Headers();
    if (range) headers.set("Range", range);

    const url = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
    let response = await fetch(url, { method, headers, signal, redirect: "follow" });

    if (!response.headers.get("content-type")?.toLowerCase().includes("text/html")) {
        return response;
    }

    let confirmationResponse = response;
    if (method === "HEAD") {
        const confirmationHeaders = new Headers(headers);
        confirmationHeaders.set("Range", "bytes=0-0");
        confirmationResponse = await fetch(url, {
            method: "GET",
            headers: confirmationHeaders,
            signal,
            redirect: "follow"
        });
    }

    const html = await confirmationResponse.text();
    const confirmationUrl = largeFileConfirmationUrl(html, fileId);
    if (!confirmationUrl) {
        throw new Error("Google Drive returned a page instead of media.");
    }

    response = await fetch(confirmationUrl, { method, headers, signal, redirect: "follow" });
    if (response.headers.get("content-type")?.toLowerCase().includes("text/html")) {
        throw new Error("Google Drive did not provide the requested media.");
    }

    return response;
}
