export type ChromaKeyColor = readonly [number, number, number];

const KEY_DISTANCE_START = 48;
const KEY_DISTANCE_END = 88;
const SPILL_SUPPRESSION = 0.85;
const MIN_ALPHA = 0.01;

function clampChannel(value: number) {
    return Math.min(255, Math.max(0, value));
}

function chroma(red: number, green: number, blue: number): readonly [number, number] {
    return [-0.168736 * red - 0.331264 * green + 0.5 * blue, 0.5 * red - 0.418688 * green - 0.081312 * blue];
}

function smoothstep(value: number) {
    const clamped = Math.min(1, Math.max(0, value));
    return clamped * clamped * (3 - 2 * clamped);
}

function median(values: number[]) {
    values.sort((left, right) => left - right);
    return values[Math.floor(values.length / 2)] ?? 0;
}

// 绿幕视频常见的是整块均匀绿底，四角取样能适应不同压缩和亮度，
// 又不会把角色身上的青蓝高光当成背景。
export function sampleAgentAvatarKeyColor(pixels: Uint8ClampedArray, width: number, height: number): ChromaKeyColor | null {
    if (width < 2 || height < 2 || pixels.length < width * height * 4) return null;
    const patch = Math.max(2, Math.min(12, Math.floor(Math.min(width, height) / 24)));
    const starts = [
        [0, 0],
        [width - patch, 0],
        [0, height - patch],
        [width - patch, height - patch],
    ] as const;
    const reds: number[] = [];
    const greens: number[] = [];
    const blues: number[] = [];
    for (const [startX, startY] of starts) {
        for (let row = 0; row < 4; row += 1) {
            const y = startY + Math.floor((row * (patch - 1)) / 3);
            for (let column = 0; column < 4; column += 1) {
                const x = startX + Math.floor((column * (patch - 1)) / 3);
                const index = (y * width + x) * 4;
                reds.push(pixels[index]);
                greens.push(pixels[index + 1]);
                blues.push(pixels[index + 2]);
            }
        }
    }
    const key: ChromaKeyColor = [median(reds), median(greens), median(blues)];
    const [red, green, blue] = key;
    if (green < 80 || green <= red * 1.35 || green <= blue * 1.35) return null;
    return key;
}

export function applyAgentAvatarChromaKey(pixels: Uint8ClampedArray, width: number, height: number, key: ChromaKeyColor) {
    const [keyRed, keyGreen, keyBlue] = key;
    const [keyCb, keyCr] = chroma(keyRed, keyGreen, keyBlue);
    const pixelCount = Math.min(Math.floor(pixels.length / 4), width * height);
    for (let pixel = 0; pixel < pixelCount; pixel += 1) {
        const index = pixel * 4;
        const red = pixels[index];
        const green = pixels[index + 1];
        const blue = pixels[index + 2];
        const [cb, cr] = chroma(red, green, blue);
        const distance = Math.sqrt((cb - keyCb) ** 2 + (cr - keyCr) ** 2);
        const alpha = smoothstep((distance - KEY_DISTANCE_START) / (KEY_DISTANCE_END - KEY_DISTANCE_START));
        if (alpha <= 0) {
            pixels[index + 3] = 0;
            continue;
        }
        let correctedRed = red;
        let correctedGreen = green;
        let correctedBlue = blue;
        if (alpha < 1) {
            // 把绿色背景从半透明边缘中减掉，避免蓝发/白边被混成青绿色。
            const backgroundWeight = (1 - alpha) / Math.max(alpha, 0.0001);
            correctedRed = red - keyRed * backgroundWeight;
            correctedGreen = green - keyGreen * backgroundWeight;
            correctedBlue = blue - keyBlue * backgroundWeight;
        }
        const greenLead = correctedGreen - Math.max(correctedRed, correctedBlue);
        if (greenLead > 0) correctedGreen -= greenLead * SPILL_SUPPRESSION;
        pixels[index] = clampChannel(correctedRed);
        pixels[index + 1] = clampChannel(correctedGreen);
        pixels[index + 2] = clampChannel(correctedBlue);
        pixels[index + 3] = Math.round(pixels[index + 3] * alpha);
    }
}

export function keyAgentAvatarPixels(pixels: Uint8ClampedArray, width: number, height: number) {
    const key = sampleAgentAvatarKeyColor(pixels, width, height);
    if (!key) return false;
    applyAgentAvatarChromaKey(pixels, width, height, key);
    return true;
}
