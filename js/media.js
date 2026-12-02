const mediaFrame = document.querySelector(".motto-media");
const configuredProxyUrl = document.querySelector('meta[name="media-proxy-url"]')?.content.trim();
const mediaProxyUrl = configuredProxyUrl?.replace(/\/+$/, "") || "";
const failedMedia = new Set();
let media = [];
let mediaQueue = [];
let activeMedia = null;
let activeId = null;
let rotationTimer;
const homeMediaDurationMs = 6000;
const videoEndBufferSeconds = 1;
const homeMediaMaxBytes = 25 * 1024 * 1024;

function isVideo(item) {
    return item.mimeType.startsWith("video/");
}

function shuffle(items) {
    const shuffled = [...items];
    for (let index = shuffled.length - 1; index > 0; index--) {
        const swapIndex = Math.floor(Math.random() * (index + 1));
        [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
    }
    return shuffled;
}

function chooseMedia(attempted) {
    if (!mediaQueue.length && attempted.size === 0) {
        failedMedia.clear();
        mediaQueue = shuffle(media.filter(item => item.id !== activeId));
    }

    if (!activeId) {
        let candidates = mediaQueue.filter(item =>
            !failedMedia.has(item.id) && !attempted.has(item.id)
        );
        const preferredImage = media.find(item =>
            item.mimeType.startsWith("image/") &&
            item.name &&
            !failedMedia.has(item.id) &&
            !attempted.has(item.id)
        );
        if (preferredImage) {
            mediaQueue = mediaQueue.filter(item => item.id !== preferredImage.id);
            return preferredImage;
        }

        const lightweight = candidates.filter(item =>
            Number(item.size) > 0 && Number(item.size) <= homeMediaMaxBytes
        );
        if (lightweight.length) candidates = lightweight;

        const images = candidates.filter(item => item.mimeType.startsWith("image/"));
        if (images.length) {
            const smallestSize = Math.min(...images.map(item => Number(item.size) || Infinity));
            candidates = images.filter(item => Number(item.size) === smallestSize);
        }

        if (candidates.length) {
            const selected = candidates[Math.floor(Math.random() * candidates.length)];
            mediaQueue = mediaQueue.filter(item => item.id !== selected.id);
            return selected;
        }
    } else {
        while (mediaQueue.length) {
            const candidate = mediaQueue.shift();
            if (
                candidate.id !== activeId &&
                !failedMedia.has(candidate.id) &&
                !attempted.has(candidate.id)
            ) {
                return candidate;
            }
        }

        if (attempted.size === 0 && failedMedia.size) {
            failedMedia.clear();
            mediaQueue = shuffle(media.filter(item => item.id !== activeId));
            if (mediaQueue.length) return mediaQueue.shift();
        }
    }

    console.error("No available portfolio media could be loaded.");
    return null;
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
        fail(new Error("Timed out while loading portfolio media."));
    }, timeoutMs);

    function fail(error) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        failedMedia.add(item.id);
        element.remove();
        console.error(`Unable to load or play ${item.name} from the portfolio media library.`, error);
        window.setTimeout(() => loadNext(attempted), 1000);
    }

    function activate() {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);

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

        rotationTimer = window.setTimeout(() => loadNext(), homeMediaDurationMs);
    }

    element.addEventListener("error", () => fail(new Error("The media request failed.")), { once: true });
    if (element instanceof HTMLVideoElement) {
        element.addEventListener("loadeddata", () => {
            const duration = element.duration;
            if (Number.isFinite(duration) && duration > 0) {
                const latestStart = Math.max(0, duration - Math.min(videoEndBufferSeconds, duration / 2));
                element.currentTime = Math.random() * latestStart;
            }
            element.play().catch(fail);
        }, { once: true });
        element.addEventListener("playing", activate, { once: true });
    } else {
        element.addEventListener("load", activate, { once: true });
    }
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
            throw new Error("No supported media has been uploaded to the portfolio library.");
        }

        media = items;
        mediaQueue = shuffle(items);
        loadNext();
    } catch (error) {
        console.error("Unable to load the portfolio media list.", error);
    }
}

if (mediaFrame) {
    initializeMedia();
}

window.addEventListener("pagehide", () => {
    window.clearTimeout(rotationTimer);
    if (activeMedia instanceof HTMLVideoElement) activeMedia.pause();
});
