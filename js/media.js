const mediaFrame = document.querySelector(".motto-media");
const configuredProxyUrl = document.querySelector('meta[name="media-proxy-url"]')?.content.trim();
const mediaProxyUrl = configuredProxyUrl?.replace(/\/+$/, "") || "";
const failedMedia = new Set();
let media = [];
let activeMedia = null;
let activeId = null;
let rotationTimer;

function isVideo(item) {
    return item.mimeType.startsWith("video/");
}

function chooseMedia(attempted) {
    let candidates = media.filter(item =>
        item.id !== activeId &&
        !failedMedia.has(item.id) &&
        !attempted.has(item.id)
    );

    if (!candidates.length && attempted.size === 0) {
        failedMedia.clear();
        candidates = media.filter(item => item.id !== activeId);
    }

    if (!candidates.length) {
        console.error("No available Google Drive media could be loaded.");
        return null;
    }

    return candidates[Math.floor(Math.random() * candidates.length)];
}

function loadNext(attempted = new Set()) {
    const item = chooseMedia(attempted);
    if (!item) return;

    attempted.add(item.id);
    const element = document.createElement(isVideo(item) ? "video" : "img");
    const source = `${mediaProxyUrl}/api/media/${item.id}`;
    let settled = false;

    if (element instanceof HTMLVideoElement) {
        element.crossOrigin = "anonymous";
        element.muted = true;
        element.playsInline = true;
        element.loop = true;
        element.preload = "metadata";
        element.setAttribute("aria-hidden", "true");
    } else {
        element.crossOrigin = "anonymous";
        element.alt = "";
        element.decoding = "async";
        element.setAttribute("aria-hidden", "true");
    }

    mediaFrame.append(element);

    const timeoutMs = Math.max(20000, Math.min(60000, Number(item.size || 0) / 1048576 * 1000));
    const timeout = window.setTimeout(() => {
        fail(new Error("Timed out while loading Google Drive media."));
    }, timeoutMs);

    function fail(error) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        failedMedia.add(item.id);
        element.remove();
        console.error(`Unable to load ${item.name} from Google Drive.`, error);
        window.setTimeout(() => loadNext(attempted), 1000);
    }

    async function activate() {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);

        if (element instanceof HTMLVideoElement) {
            try {
                await element.play();
            } catch (error) {
                console.error(`Unable to autoplay ${item.name}.`, error);
            }
        }

        element.classList.add("is-active");
        const previous = activeMedia;
        activeMedia = element;
        activeId = item.id;
        failedMedia.delete(item.id);

        if (previous) {
            window.setTimeout(() => {
                if (previous instanceof HTMLVideoElement) previous.pause();
                previous.remove();
            }, 500);
        }

        rotationTimer = window.setTimeout(() => loadNext(), 12000);
    }

    element.addEventListener("error", () => fail(new Error("The media request failed.")), { once: true });
    element.addEventListener(
        element instanceof HTMLVideoElement ? "loadeddata" : "load",
        activate,
        { once: true }
    );
    element.src = source;

    if (element instanceof HTMLVideoElement) element.load();
}

async function initializeMedia() {
    try {
        const response = await fetch(`${mediaProxyUrl}/api/media/list`);
        if (!response.ok) {
            throw new Error(`Drive media listing failed with HTTP ${response.status}.`);
        }

        const items = await response.json();
        if (!Array.isArray(items) || items.length === 0) {
            throw new Error("The shared Drive folder contains no supported image or video files.");
        }

        media = items;
        loadNext();
    } catch (error) {
        console.error("Unable to load the media list from Google Drive.", error);
    }
}

if (mediaFrame) {
    initializeMedia();
}

window.addEventListener("pagehide", () => {
    window.clearTimeout(rotationTimer);
    if (activeMedia instanceof HTMLVideoElement) activeMedia.pause();
});
