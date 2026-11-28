document.addEventListener('mousemove', (event) => {
    const element = document.elementFromPoint(event.clientX, event.clientY);
    if (!element || element === document.body || element === document.documentElement) return;

    // Using a canvas to get the exact color under the mouse pointer
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');

    // We need to draw the element/image to canvas to get the color.
    // However, drawing an arbitrary DOM element to canvas is hard.
    // A simpler way of "sampling from element" is to check the computed style
    // or use the fact that mouseover/mousemove tells us which element we are on.
    // But the user wants to sample from "image or element that on page".
    // If it's an image, we can use the image data.
    // For a generic element, we can get the color of the element itself.

    // To truly sample a pixel from an image, we'd need the image source.
    // To sample a color from an element, we can get the computed style of the element.

    // Let's try to get the color of the element at the mouse position.
    // For images, this is tricky without a canvas approach.
    // To get the pixel color from an image, we can't easily do it with just the DOM element.

    // BUT, if the element is an IMG, we can use a canvas.

    let color;
    if (element.tagName === 'IMG') {
        const img = element;
        const tempCanvas = document.createElement('canvas');
        const tempCtx = tempCanvas.getContext('2d');
        tempCanvas.width = img.naturalWidth;
        tempCanvas.height = img.naturalHeight;
        try {
            tempCtx.drawImage(img, 0, 0);
            // We need to find the coordinates relative to the image
            const rect = img.getBoundingClientRect();
            const x = event.clientX - rect.left;
            const y = event.clientY - rect.top;
            const pixel = tempCtx.getImageData(x, y, 1, 1).data;
            color = `rgb(${pixel[0]}, ${pixel[1]}, ${pixel[2]})`;
        } catch (e) {
            // Fallback if image is cross-origin or fails
            color = getComputedStyle(element).backgroundColor;
        }
    } else {
        const style = window.getComputedStyle(element);
        // Try background color, then color (for text)
        color = style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent'
                ? style.backgroundColor
                : style.color;
    }

    if (color && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') {
        updateBackgroundColor(color);
    }
});

function updateBackgroundColor(rgbString) {
    // Convert RGB to HSL to reduce saturation
    const rgbValues = rgbString.match(/\d+/g);
    if (!rgbValues) return;

    let r = parseInt(rgbValues[0]) / 255;
    let g = parseInt(rgbValues[1]) / 255;
    let b = parseInt(rgbValues[2]) / 255;

    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;

    if (max === min) {
        h = s = 0; // achromatic
    } else {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
    }

    // Reduce saturation to 20%
    s = s * 0.2;

    // Convert HSL back to RGB
    const [newR, newG, newB] = hslToRgb(h, s, l);
    document.body.style.backgroundColor = `rgb(${newR}, ${newG}, ${newB})`;
}

function hslToRgb(h, s, l) {
    let r, g, b;
    if (s === 0) {
        r = g = b = l; // achromatic
    } else {
        const hue2rgb = (p, q, t) => {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1 / 6) return p + (q - p) * 6 * t;
            if (t < 1 / 2) return q;
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
            return p;
        };
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        r = hue2rgb(p, q, h + 1 / 3);
        g = hue2rgb(p, q, h);
        b = hue2rgb(p, q, h - 1 / 3);
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

console.log("Advanced color sampler script loaded successfully!");
