const media = [
    { id: "1j7LjVfIiJT7KiPRVRtFe3PpuCrGs7t8e", name: "2019_Piggy.jpg" },
    { id: "1-kOqHYqvP6QgikuBM8-WzhRN2ZtwgkYs", name: "2021_xmastree.gif" },
    { id: "1-iuOfVuLV41CK32hZ4W1Czprj47VEkun", name: "2022_GoTiger.gif" },
    { id: "161FoiDA9khlM0NzRFy2Du0R3n3zu1Iap", name: "2023_YoRabbit.png" },
    { id: "1OKRcaFZgrKp_YuOh2gc3JP-q-y6rTjYd", name: "2024_Dragon.mp4" },
    { id: "1-IR0egeMS98Q5rs8YLg-bwgARk8_c2xJ", name: "2025_FunnySnake.mp4" },
    { id: "1pn06MCh4jMoE0SWXjILClO2euWg-hHC9", name: "BKK.jpg" },
    { id: "1-Pkosxl4xsrmMOfyOx5V5P8MfL5S2oS4", name: "BooKieaka_Profile2024.png" },
    { id: "1WPLvtMiFFSxYzWt0N-fBB0gffYxTa7te", name: "BW2018-04edit.mp4" },
    { id: "1T7yzW2n7TKwMR23U4NHnWG1bBNZltGog", name: "DDLogo.mp4" },
    { id: "1ikiSKs3PHh5FKklrwupRwEtymkav9jKK", name: "DMHT FinalShot.mp4" },
    { id: "1N4jAitpY01VUNcLRWg5gtrVm_E71OgYm", name: "Elder_02.mp4" },
    { id: "1w0t16l2x2pGuYV7XiuRvOEbON4YiTMoa", name: "FOX_songran_Master.mp4" },
    { id: "1rXBzQW59WaSx2zhyc4ivjJhu96OHM1Ez", name: "Graph05.mp4" },
    { id: "1-VTARWvoXyhbTc-KA1A4uS9UZ3hZmy6N", name: "HMBhumibol.png" },
    { id: "1SwrdAqX8cA5rDen4sHkOYF-2xYiySYBG", name: "ItDemoReel.mp4" },
    { id: "1rA-b2mOB-4gi7Lwu7VD0-VRYdTnbQJ3K", name: "JD_Short_Master.mp4" },
    { id: "1jn_XzGhDGqqlERY3fnEXmRN_IheqQPUT", name: "JG40_CG.mp4" },
    { id: "108shJJkJrPWwUy0biKT0Hv1KYdG5E9Ri", name: "KC_Open.mp4" },
    { id: "1ALuduf01Dj99cTpMB4XKBhEJOmiFdLP4", name: "Map25d.mp4" },
    { id: "1eT-AkxpCqWehuC167XsqLsmFzGROHnrV", name: "MasterCorruption_2.mp4" },
    { id: "1DfvfoW0JWgWQNJQqqMDLDx82hVrRksYc", name: "Muscle shooting soccer SIDE on alpha channel.mp4" }
];

const mediaFrame = document.querySelector(".motto-media");
const configuredProxyUrl = document.querySelector('meta[name="media-proxy-url"]')?.content.trim();
const mediaProxyUrl = configuredProxyUrl?.replace(/\/+$/, "") || "";
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const failedMedia = new Set();
let activeMedia = null;
let activeId = null;
let rotationTimer;

function isVideo(item) {
    return item.name.toLowerCase().endsWith(".mp4");
}

function chooseMedia(attempted) {
    let candidates = media.filter(item =>
        item.id !== activeId &&
        !failedMedia.has(item.id) &&
        !attempted.has(item.id) &&
        (!reducedMotion || !/\.(gif|mp4)$/i.test(item.name))
    );

    if (!candidates.length && attempted.size === 0) {
        failedMedia.clear();
        candidates = media.filter(item =>
            item.id !== activeId && (!reducedMotion || !/\.(gif|mp4)$/i.test(item.name))
        );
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

    const timeout = window.setTimeout(() => {
        fail(new Error("Timed out while loading Google Drive media."));
    }, 20000);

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

        if (element instanceof HTMLVideoElement && !reducedMotion) {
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

        if (!reducedMotion) {
            rotationTimer = window.setTimeout(() => loadNext(), 12000);
        }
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

if (mediaFrame) {
    loadNext();
}

window.addEventListener("pagehide", () => {
    window.clearTimeout(rotationTimer);
    if (activeMedia instanceof HTMLVideoElement) activeMedia.pause();
});
