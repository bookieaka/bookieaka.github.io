const player = document.querySelector("#portfolio-player");
const playerStatus = document.querySelector("#portfolio-status");
const thumbnailTrack = document.querySelector("#portfolio-thumbnails");
const listStatus = document.querySelector("#portfolio-list-status");
const countStatus = document.querySelector("#portfolio-count");
const selectedNames = document.querySelectorAll(".portfolio-selected-name");
const carouselButtons = document.querySelectorAll(".portfolio-carousel__arrow");
const configuredProxyUrl = document.querySelector('meta[name="media-proxy-url"]')?.content.trim();
const mediaProxyUrl = configuredProxyUrl?.replace(/\/+$/, "") || "";
const mediaUrl = id => `${mediaProxyUrl}/api/media/${encodeURIComponent(id)}`;

let media = [];
let selectedIndex = -1;
let thumbnailObserver;
let activeMediaElement;

function isVideo(item) {
    return item.mimeType.startsWith("video/");
}

function setPlayerMessage(message) {
    playerStatus.textContent = message;
    playerStatus.hidden = !message;
}

function displayNameFor(item, index) {
    return item.name?.replace(/\.[^.]+$/, "") || `Media ${index + 1}`;
}

function createThumbnail(item, index) {
    const labelText = displayNameFor(item, index);
    const button = document.createElement("button");
    button.className = "portfolio-thumbnail";
    button.type = "button";
    button.setAttribute("aria-label", `Play ${labelText}`);
    button.setAttribute("aria-pressed", "false");
    button.dataset.index = String(index);

    const preview = document.createElement(isVideo(item) ? "video" : "img");
    preview.className = "portfolio-thumbnail__preview";
    preview.crossOrigin = "anonymous";
    preview.dataset.src = mediaUrl(item.id);

    if (preview instanceof HTMLVideoElement) {
        preview.muted = true;
        preview.loop = true;
        preview.playsInline = true;
        preview.preload = "none";
        preview.setAttribute("aria-hidden", "true");
    } else {
        preview.alt = "";
        preview.loading = "lazy";
        preview.decoding = "async";
        preview.setAttribute("aria-hidden", "true");
    }

    const label = document.createElement("span");
    label.className = "portfolio-thumbnail__label";
    label.textContent = labelText;
    button.append(preview, label);
    button.addEventListener("click", () => selectMedia(index, true));

    return button;
}

function loadThumbnail(button) {
    const preview = button.querySelector(".portfolio-thumbnail__preview");
    if (!preview || preview.src) return;

    preview.addEventListener("error", () => {
        button.classList.add("is-unavailable");
        console.error(`Unable to load the thumbnail for ${button.getAttribute("aria-label")}.`);
    }, { once: true });

    preview.src = preview.dataset.src;
    if (preview instanceof HTMLVideoElement) {
        preview.addEventListener("loadeddata", () => {
            preview.play().catch(error => {
                console.warn("A muted portfolio thumbnail could not autoplay.", error);
            });
        }, { once: true });
        preview.load();
    }
}

function updateCarouselControls() {
    const canNavigate = media.length > 1;
    carouselButtons.forEach(button => {
        button.disabled = !canNavigate;
    });

    if (selectedIndex >= 0) {
        countStatus.textContent = `${selectedIndex + 1} / ${media.length}`;
    }
}

function selectMedia(index, shouldPlay) {
    const item = media[index];
    if (!item) return;

    selectedIndex = index;
    selectedNames.forEach(selectedName => {
        selectedName.textContent = displayNameFor(item, index);
        selectedName.hidden = false;
    });
    thumbnailTrack.querySelectorAll(".portfolio-thumbnail").forEach((button, buttonIndex) => {
        button.setAttribute("aria-pressed", String(buttonIndex === index));
    });
    thumbnailTrack.querySelector(`[data-index="${index}"]`)?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
    });
    updateCarouselControls();

    const element = document.createElement(isVideo(item) ? "video" : "img");
    element.className = "portfolio-player__media";
    element.crossOrigin = "anonymous";
    element.alt = isVideo(item) ? "" : item.name || "Selected portfolio image";
    element.setAttribute("aria-label", item.name || "Selected portfolio media");
    element.addEventListener("error", () => {
        if (activeMediaElement === element) {
            setPlayerMessage(`Unable to load ${item.name || "this media"}. Choose another thumbnail.`);
        }
    }, { once: true });

    if (element instanceof HTMLVideoElement) {
        element.controls = true;
        element.muted = false;
        element.playsInline = true;
        element.preload = "auto";
        element.addEventListener("loadeddata", () => {
            if (activeMediaElement === element) setPlayerMessage("");
        }, { once: true });
    } else {
        element.addEventListener("load", () => {
            if (activeMediaElement === element) setPlayerMessage("");
        }, { once: true });
    }

    if (activeMediaElement instanceof HTMLVideoElement) activeMediaElement.pause();
    activeMediaElement?.remove();
    activeMediaElement = element;
    player.append(element);
    setPlayerMessage(`Loading ${item.name || "selected media"}…`);
    element.src = mediaUrl(item.id);

    if (element instanceof HTMLVideoElement) {
        element.load();
        if (shouldPlay) {
            element.play().catch(error => {
                if (activeMediaElement === element) {
                    setPlayerMessage(`Playback could not start automatically. Use the player controls to play ${item.name || "this video"}.`);
                }
                console.warn(`Unable to start playback for ${item.name || "selected video"}.`, error);
            });
        }
    }
}

function setCarouselMessage(message) {
    listStatus.textContent = message;
    listStatus.hidden = !message;
}

async function initializePortfolio() {
    if (!mediaProxyUrl) {
        throw new Error("The media proxy URL is not configured for the portfolio page.");
    }

    const response = await fetch(`${mediaProxyUrl}/api/media/list`);
    if (!response.ok) {
        throw new Error(`Portfolio media listing failed with HTTP ${response.status}.`);
    }

    const items = await response.json();
    if (!Array.isArray(items)) {
        throw new Error("The Drive media listing was not a valid list.");
    }

    media = items.filter(item =>
        item &&
        typeof item.id === "string" &&
        typeof item.mimeType === "string" &&
        (item.mimeType.startsWith("image/") || item.mimeType.startsWith("video/"))
    );
    if (!media.length) {
        throw new Error("No supported media has been uploaded to the portfolio library.");
    }

    if ("IntersectionObserver" in window) {
        thumbnailObserver = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    loadThumbnail(entry.target);
                    thumbnailObserver.unobserve(entry.target);
                }
            });
        }, { root: thumbnailTrack, rootMargin: "0px 120px" });
    }

    media.forEach((item, index) => {
        const button = createThumbnail(item, index);
        thumbnailTrack.append(button);
        if (thumbnailObserver) thumbnailObserver.observe(button);
        else loadThumbnail(button);
    });

    setCarouselMessage("");
    updateCarouselControls();
    selectMedia(0, false);
}

carouselButtons.forEach(button => {
    button.addEventListener("click", () => {
        if (!media.length) return;
        const direction = Number(button.dataset.direction);
        selectMedia((selectedIndex + direction + media.length) % media.length, true);
    });
});

if (player && thumbnailTrack) {
    initializePortfolio().catch(error => {
        console.error("Unable to initialize the portfolio media.", error);
        setPlayerMessage("Portfolio media could not be loaded. Please try again later.");
        setCarouselMessage("Unable to load portfolio thumbnails.");
    });
}

window.addEventListener("pagehide", () => {
    thumbnailObserver?.disconnect();
    if (activeMediaElement instanceof HTMLVideoElement) activeMediaElement.pause();
    thumbnailTrack?.querySelectorAll("video").forEach(video => video.pause());
});
