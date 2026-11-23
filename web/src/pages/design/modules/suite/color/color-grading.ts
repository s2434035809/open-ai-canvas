export type RGB = [number, number, number];
export type CurvePoint = [number, number];

export const BASIC_CONTROLS = [
    { key: "exposure", label: "曝光", min: -5, max: 5, step: 0.05 },
    { key: "contrast", label: "对比度", min: -100, max: 100, step: 1 },
    { key: "highlights", label: "高光", min: -100, max: 100, step: 1 },
    { key: "shadows", label: "阴影", min: -100, max: 100, step: 1 },
    { key: "temperature", label: "色温", min: -100, max: 100, step: 1 },
    { key: "tint", label: "色调", min: -100, max: 100, step: 1 },
    { key: "saturation", label: "饱和度", min: -100, max: 100, step: 1 },
] as const;

export const WHEELS = { lift: "阴影 Lift", gamma: "中间调 Gamma", gain: "高光 Gain" } as const;
export const CURVE_CHANNELS = ["rgb", "r", "g", "b"] as const;
export const HUE_CHANNELS = [
    { key: "red", label: "红", angle: 0 },
    { key: "orange", label: "橙", angle: 30 },
    { key: "yellow", label: "黄", angle: 60 },
    { key: "green", label: "绿", angle: 120 },
    { key: "cyan", label: "青", angle: 180 },
    { key: "blue", label: "蓝", angle: 240 },
    { key: "violet", label: "紫", angle: 270 },
    { key: "magenta", label: "洋红", angle: 315 },
] as const;

export const LUT_PRESETS = {
    none: "无 LUT",
    warmFilm: "暖色胶片",
    tealOrange: "青橙电影",
    fresh: "日系清透",
    vintage: "复古港风",
    monochrome: "高反差黑白",
    cold: "冷灰电影",
    sunset: "日落暖调",
    matte: "低饱和哑光",
    documentary: "自然纪录",
    night: "暗夜蓝调",
    custom: "自定义 LUT",
} as const;

export const CROP_RATIOS = { source: "原比例", free: "自由裁剪", "1:1": "1:1", "4:5": "4:5", "3:4": "3:4", "9:16": "9:16", "16:9": "16:9", "2.39:1": "2.39:1" } as const;

type BasicParams = Record<(typeof BASIC_CONTROLS)[number]["key"], number>;
type Wheel = { rgb: RGB; light: number };
type HslShift = { hue: number; saturation: number; lightness: number };
export type ColorCrop = { ratio: keyof typeof CROP_RATIOS; x: number; y: number; width: number; height: number; rotation: 0 | 90 | 180 | 270; flipH: boolean; flipV: boolean };
export type ColorGradingParams = {
    basic: BasicParams;
    wheels: Record<keyof typeof WHEELS, Wheel>;
    curves: Record<(typeof CURVE_CHANNELS)[number], CurvePoint[]>;
    hsl: Record<(typeof HUE_CHANNELS)[number]["key"], HslShift>;
    lut: { preset: keyof typeof LUT_PRESETS; strength: number };
    crop: ColorCrop;
};

const neutralWheel = (): Wheel => ({ rgb: [0, 0, 0], light: 0 });
const neutralCurve = (): CurvePoint[] => [
    [0, 0],
    [1, 1],
];
const neutralHue = (): HslShift => ({ hue: 0, saturation: 0, lightness: 0 });

export const DEFAULT_COLOR_GRADING: ColorGradingParams = {
    basic: { exposure: 0, contrast: 0, highlights: 0, shadows: 0, temperature: 0, tint: 0, saturation: 0 },
    wheels: { lift: neutralWheel(), gamma: neutralWheel(), gain: neutralWheel() },
    curves: { rgb: neutralCurve(), r: neutralCurve(), g: neutralCurve(), b: neutralCurve() },
    hsl: { red: neutralHue(), orange: neutralHue(), yellow: neutralHue(), green: neutralHue(), cyan: neutralHue(), blue: neutralHue(), violet: neutralHue(), magenta: neutralHue() },
    lut: { preset: "none", strength: 100 },
    crop: { ratio: "source", x: 0, y: 0, width: 1, height: 1, rotation: 0, flipH: false, flipV: false },
};

function colorRecord(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${path} 应为对象`);
    const record = value as Record<string, unknown>;
    if (Object.keys(record).length !== keys.length || keys.some((key) => !Object.hasOwn(record, key))) throw new Error(`${path} 字段不完整或包含未知字段`);
    return record;
}

function colorNumber(value: unknown, min: number, max: number, path: string): number {
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new Error(`${path} 须介于 ${min} 与 ${max} 之间`);
    return value;
}

function colorKey<T extends Record<string, string>>(options: T, value: unknown, path: string): keyof T {
    if (typeof value !== "string" || !Object.hasOwn(options, value)) throw new Error(`${path} 选项无效`);
    return value;
}

export const ColorGradingParamsSchema = {
    parse(value: unknown): ColorGradingParams {
        const root = colorRecord(value, "调色参数", ["basic", "wheels", "curves", "hsl", "lut", "crop"]);
        const basicValue = colorRecord(
            root.basic,
            "basic",
            BASIC_CONTROLS.map(({ key }) => key),
        );
        const basic = Object.fromEntries(BASIC_CONTROLS.map(({ key, min, max }) => [key, colorNumber(basicValue[key], min, max, key)])) as BasicParams;
        const wheelKeys = Object.keys(WHEELS);
        const wheelValue = colorRecord(root.wheels, "wheels", wheelKeys);
        const wheels = Object.fromEntries(
            wheelKeys.map((key) => {
                const wheel = colorRecord(wheelValue[key], key, ["rgb", "light"]);
                if (!Array.isArray(wheel.rgb) || wheel.rgb.length !== 3) throw new Error(`${key} 须有三个颜色分量`);
                const rgb = wheel.rgb.map((item, index) => colorNumber(item, -100, 100, `${key}.rgb[${index}]`)) as RGB;
                return [key, { rgb, light: colorNumber(wheel.light, -100, 100, `${key}.light`) }];
            }),
        ) as ColorGradingParams["wheels"];
        const curveValue = colorRecord(root.curves, "curves", CURVE_CHANNELS);
        const curves = Object.fromEntries(
            CURVE_CHANNELS.map((key) => {
                const raw = curveValue[key];
                if (!Array.isArray(raw) || raw.length < 2 || raw.length > 16) throw new Error(`${key} 曲线须有 2–16 个控制点`);
                const points = raw.map((point, index): CurvePoint => {
                    if (!Array.isArray(point) || point.length !== 2) throw new Error(`${key} 曲线控制点格式错误`);
                    return [colorNumber(point[0], 0, 1, `${key}[${index}].x`), colorNumber(point[1], 0, 1, `${key}[${index}].y`)];
                });
                if (points[0]![0] !== 0 || points.at(-1)![0] !== 1 || points.some(([x], index) => index > 0 && x - points[index - 1]![0] < 0.004)) {
                    throw new Error(`${key} 曲线必须从 0 排列至 1，横坐标间距至少为 0.004`);
                }
                return [key, points];
            }),
        ) as ColorGradingParams["curves"];
        const hslValue = colorRecord(
            root.hsl,
            "hsl",
            HUE_CHANNELS.map(({ key }) => key),
        );
        const hsl = Object.fromEntries(
            HUE_CHANNELS.map(({ key }) => {
                const channel = colorRecord(hslValue[key], key, ["hue", "saturation", "lightness"]);
                return [
                    key,
                    {
                        hue: colorNumber(channel.hue, -180, 180, `${key}.hue`),
                        saturation: colorNumber(channel.saturation, -100, 100, `${key}.saturation`),
                        lightness: colorNumber(channel.lightness, -100, 100, `${key}.lightness`),
                    },
                ];
            }),
        ) as ColorGradingParams["hsl"];
        const lutValue = colorRecord(root.lut, "lut", ["preset", "strength"]);
        const lut = { preset: colorKey(LUT_PRESETS, lutValue.preset, "LUT"), strength: colorNumber(lutValue.strength, 0, 100, "LUT 强度") };
        const cropValue = colorRecord(root.crop, "crop", ["ratio", "x", "y", "width", "height", "rotation", "flipH", "flipV"]);
        const { rotation, flipH, flipV } = cropValue;
        if (rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) throw new Error("旋转仅支持 90° 步长");
        if (typeof flipH !== "boolean" || typeof flipV !== "boolean") throw new Error("翻转须为布尔值");
        const x = colorNumber(cropValue.x, 0, 0.98, "裁剪起点 X");
        const y = colorNumber(cropValue.y, 0, 0.98, "裁剪起点 Y");
        const crop: ColorCrop = {
            ratio: colorKey(CROP_RATIOS, cropValue.ratio, "裁剪比例"),
            x,
            y,
            width: colorNumber(cropValue.width, 0.02, 1 - x + 1e-9, "裁剪宽度"),
            height: colorNumber(cropValue.height, 0.02, 1 - y + 1e-9, "裁剪高度"),
            rotation,
            flipH,
            flipV,
        };
        return { basic, wheels, curves, hsl, lut, crop };
    },
};

export function parseColorGradingResponse(response: string) {
    const trimmed = response.trim();
    const body = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)?.[1] ?? trimmed;
    let value: unknown;
    try {
        value = JSON.parse(body);
    } catch {
        throw new Error("小影未返回有效的调色 JSON");
    }
    const params = ColorGradingParamsSchema.parse(value);
    if (params.lut.preset === "custom") throw new Error("自动调色须使用内置 LUT 或关闭 LUT");
    return params;
}

export type ColorCube = { size: number; title: string; domainMin: RGB; domainMax: RGB; values: Float32Array };

const UNIT_MIN: RGB = [0, 0, 0];
const UNIT_MAX: RGB = [1, 1, 1];
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function cubeTriplet(tokens: string[], line: number): RGB {
    const numbers = tokens.map(Number);
    if (tokens.length !== 3 || tokens.some((token, index) => !DECIMAL.test(token) || !Number.isFinite(Math.fround(numbers[index]!)))) {
        throw new Error(`第 ${line} 行应为三个有限的十进制数`);
    }
    return numbers as RGB;
}

export function parseCube(source: string): ColorCube {
    let size = 0;
    let title = "";
    let domainMin = UNIT_MIN;
    let domainMax = UNIT_MAX;
    let values: Float32Array | undefined;
    let row = 0;
    const seen = new Set<string>();
    for (const [index, raw] of source.split(/\r?\n/).entries()) {
        const lineNumber = index + 1;
        const line = (raw.trim().startsWith("TITLE") ? raw.replace(/("[^"\r\n]*")\s*#.*$/, "$1") : raw.split("#", 1)[0]!).trim();
        if (!line) continue;
        const [key, ...tokens] = line.split(/\s+/);
        if (key === "TITLE" || key === "LUT_3D_SIZE" || key === "DOMAIN_MIN" || key === "DOMAIN_MAX") {
            if (row > 0 || seen.has(key)) throw new Error(`第 ${lineNumber} 行 LUT 声明重复或位于颜色数据之后`);
            seen.add(key);
            if (key === "TITLE") {
                const quoted = /^TITLE\s+"([^"\r\n]*)"$/.exec(line);
                if (!quoted) throw new Error(`第 ${lineNumber} 行 TITLE 格式错误`);
                title = quoted[1]!;
            } else if (key === "LUT_3D_SIZE") {
                size = Number(tokens[0]);
                if (tokens.length !== 1 || !/^\d+$/.test(tokens[0]!) || !Number.isInteger(size) || size < 2 || size > 65) throw new Error("3D LUT 尺寸必须在 2–65 之间");
                values = new Float32Array(size ** 3 * 3);
            } else if (key === "DOMAIN_MIN") domainMin = cubeTriplet(tokens, lineNumber);
            else domainMax = cubeTriplet(tokens, lineNumber);
            continue;
        }
        if (!values) throw new Error("请导入包含 LUT_3D_SIZE 的 3D .cube 文件");
        if (row >= size ** 3) throw new Error("LUT 包含多余颜色行");
        values.set(cubeTriplet([key!, ...tokens], lineNumber), row * 3);
        row++;
    }
    if (!values || row !== size ** 3) throw new Error(`LUT 颜色行数不匹配，预期 ${size ** 3} 行，读取到 ${row} 行`);
    if (domainMin.some((min, index) => min >= domainMax[index]!)) throw new Error("LUT 输入域最小值必须小于最大值");
    return { size, title, domainMin, domainMax, values };
}

export function encodeCube(cube: ColorCube, title = cube.title): string {
    const lines = [`TITLE "${title.replace(/["\r\n]/g, " ")}"`, `LUT_3D_SIZE ${cube.size}`, `DOMAIN_MIN ${cube.domainMin.join(" ")}`, `DOMAIN_MAX ${cube.domainMax.join(" ")}`];
    for (let i = 0; i < cube.values.length; i += 3) {
        lines.push(`${cube.values[i]!.toFixed(7)} ${cube.values[i + 1]!.toFixed(7)} ${cube.values[i + 2]!.toFixed(7)}`);
    }
    return `${lines.join("\n")}\n`;
}

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const mix = (from: number, to: number, weight: number) => from + (to - from) * weight;
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function sampleColorCubeInto(cube: ColorCube, r: number, g: number, b: number, out: RGB): void {
    const { size, domainMin, domainMax, values } = cube;
    const max = size - 1;
    const x = clamp((r - domainMin[0]) / (domainMax[0] - domainMin[0])) * max;
    const y = clamp((g - domainMin[1]) / (domainMax[1] - domainMin[1])) * max;
    const z = clamp((b - domainMin[2]) / (domainMax[2] - domainMin[2])) * max;
    const ix = Math.min(max - 1, Math.floor(x));
    const iy = Math.min(max - 1, Math.floor(y));
    const iz = Math.min(max - 1, Math.floor(z));
    const fx = x - ix;
    const fy = y - iy;
    const fz = z - iz;
    const row = size * 3;
    const slice = size * row;
    const corner = iz * slice + iy * row + ix * 3;
    for (let channel = 0; channel < 3; channel++) {
        const i = corner + channel;
        const front = mix(mix(values[i]!, values[i + 3]!, fx), mix(values[i + row]!, values[i + row + 3]!, fx), fy);
        const back = mix(mix(values[i + slice]!, values[i + slice + 3]!, fx), mix(values[i + slice + row]!, values[i + slice + row + 3]!, fx), fy);
        out[channel] = mix(front, back, fz);
    }
}

export function sampleColorCube(cube: ColorCube, color: RGB): RGB {
    const output: RGB = [0, 0, 0];
    sampleColorCubeInto(cube, ...color, output);
    return output;
}

// Shape-preserving cubic interpolation keeps well-defined control points and avoids luma overshoot.
export function sampleCurve(points: readonly CurvePoint[], x: number): number {
    if (x <= 0) return points[0]![1];
    if (x >= 1) return points.at(-1)![1];
    const segment = points.findIndex(([at]) => at > x) - 1;
    const a = points[segment]!;
    const b = points[segment + 1]!;
    const width = b[0] - a[0];
    const slope = (b[1] - a[1]) / width;
    const tangent = (left: number, right: number) => (left * right <= 0 ? 0 : (2 * left * right) / (left + right));
    const prev = points[segment - 1];
    const next = points[segment + 2];
    const m0 = prev ? tangent((a[1] - prev[1]) / (a[0] - prev[0]), slope) : slope;
    const m1 = next ? tangent(slope, (next[1] - b[1]) / (next[0] - b[0])) : slope;
    const t = (x - a[0]) / width;
    return clamp(mix(a[1], b[1], t * t * (3 - 2 * t)) + t * (1 - t) * width * ((1 - t) * m0 - t * m1), Math.min(a[1], b[1]), Math.max(a[1], b[1]));
}

function hueColor(color: RGB, channels: ColorGradingParams["hsl"]): RGB {
    const [r, g, b] = color;
    const low = Math.min(r, g, b);
    const high = Math.max(r, g, b);
    const range = high - low;
    if (range < 1e-6) return color;
    const sector = high === r ? (g - b) / range : high === g ? 2 + (b - r) / range : 4 + (r - g) / range;
    const hue = (sector * 60 + 360) % 360;
    const next = HUE_CHANNELS.findIndex(({ angle }) => angle > hue);
    const left = HUE_CHANNELS[next === -1 ? HUE_CHANNELS.length - 1 : next - 1]!;
    const right = HUE_CHANNELS[next === -1 ? 0 : next]!;
    const t = (hue - left.angle) / ((right.angle || 360) - left.angle);
    const a = channels[left.key];
    const z = channels[right.key];
    const h = ((hue + mix(a.hue, z.hue, t) + 360) % 360) / 60;
    const originalLight = (high + low) / 2;
    const originalSaturation = range / (1 - Math.abs(2 * originalLight - 1));
    const saturation = clamp(originalSaturation * (1 + mix(a.saturation, z.saturation, t) / 100));
    const light = clamp(originalLight + mix(a.lightness, z.lightness, t) / 100);
    const chroma = (1 - Math.abs(2 * light - 1)) * saturation;
    const intermediate = chroma * (1 - Math.abs((h % 2) - 1));
    const offset = light - chroma / 2;
    switch (Math.floor(h)) {
        case 0:
            return [chroma + offset, intermediate + offset, offset];
        case 1:
            return [intermediate + offset, chroma + offset, offset];
        case 2:
            return [offset, chroma + offset, intermediate + offset];
        case 3:
            return [offset, intermediate + offset, chroma + offset];
        case 4:
            return [intermediate + offset, offset, chroma + offset];
        default:
            return [chroma + offset, offset, intermediate + offset];
    }
}

type BuiltInLook = Exclude<keyof typeof LUT_PRESETS, "none" | "custom">;
const LOOKS: Record<BuiltInLook, [contrast: number, saturation: number, fade: number, shadow: RGB, highlight: RGB]> = {
    warmFilm: [1.12, 0.9, 0.026, [0.025, 0.007, -0.016], [0.054, 0.018, -0.039]],
    tealOrange: [1.13, 1.08, 0.012, [-0.045, 0.033, 0.053], [0.07, 0.025, -0.037]],
    fresh: [0.93, 0.87, 0.054, [0.006, 0.022, 0.029], [0.043, 0.044, 0.033]],
    vintage: [1.19, 1.11, 0.023, [0.047, -0.042, 0.015], [0.072, 0.025, -0.06]],
    monochrome: [1.32, 0, 0.005, [0, 0, 0], [0, 0, 0]],
    cold: [1.06, 0.67, 0.035, [-0.022, 0.006, 0.052], [-0.021, -0.006, 0.023]],
    sunset: [1.04, 1.12, 0.02, [0.027, -0.014, 0.012], [0.1, 0.038, -0.077]],
    matte: [0.94, 0.65, 0.063, [0.027, 0.025, 0.01], [0.022, 0.018, 0.006]],
    documentary: [1.07, 0.95, 0.01, [-0.006, 0.007, 0.003], [0.02, 0.011, -0.013]],
    night: [1.15, 0.78, 0.014, [-0.029, 0.006, 0.057], [-0.039, -0.02, 0.059]],
};

function applyLook(color: RGB, preset: BuiltInLook): RGB {
    const [contrast, saturation, fade, shadow, highlight] = LOOKS[preset];
    const luminance = luma(...color);
    return color.map((value, channel) => {
        const contrasted = (mix(luminance, value, saturation) - 0.5) * contrast + 0.5;
        return clamp(contrasted * (1 - fade) + fade + mix(shadow[channel]!, highlight[channel]!, luminance));
    }) as RGB;
}

const linearize = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const encodeSrgb = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

export function buildColorTransform(params: ColorGradingParams, customLut?: ColorCube): (color: RGB) => RGB {
    const { basic, wheels, curves, hsl, lut } = params;
    const wheelNames = ["lift", "gamma", "gain"] as const;
    const exposed = 2 ** basic.exposure;
    const contrast = 2 ** (basic.contrast / 100);
    const saturation = 1 + basic.saturation / 100;
    const useHsl = Object.values(hsl).some((shift) => shift.hue || shift.saturation || shift.lightness);
    const offset = wheelNames.map((name) => {
        const { rgb, light } = wheels[name];
        return rgb.map((value) => (value * 0.25 + light * 0.25) / 100);
    });
    const tables = CURVE_CHANNELS.map((name) => Float32Array.from({ length: 1025 }, (_, index) => sampleCurve(curves[name], index / 1024)));
    const lookup = (table: Float32Array, value: number) => {
        const index = clamp(value) * 1024;
        const low = Math.min(1023, Math.floor(index));
        return mix(table[low]!, table[low + 1]!, index - low);
    };
    if (lut.preset === "custom" && !customLut) throw new Error("当前项目缺少自定义 LUT 文件");
    return (input) => {
        const color = (exposed === 1 ? input : input.map((value) => encodeSrgb(linearize(value) * exposed))) as RGB;
        const luminance = clamp(luma(...color));
        const shadow = (basic.shadows / 100) * 0.42 * (1 - luminance) ** 2;
        const highlight = (basic.highlights / 100) * 0.42 * luminance ** 2;
        const weights = [(1 - luminance) ** 2, 4 * luminance * (1 - luminance), luminance ** 2];
        let output = color.map((value, index) => {
            const warmth = (basic.temperature / 100) * [0.12, 0.025, -0.14][index]!;
            const tint = (basic.tint / 100) * [0.055, -0.1, 0.055][index]!;
            const balance = offset[0]![index]! * weights[0]! + offset[1]![index]! * weights[1]! + offset[2]![index]! * weights[2]!;
            return clamp((value - 0.5) * contrast + 0.5 + shadow + highlight + warmth + tint + balance);
        }) as RGB;
        const adjustedLuma = luma(...output);
        output = output.map((value, index) => lookup(tables[index + 1]!, lookup(tables[0]!, mix(adjustedLuma, value, saturation)))) as RGB;
        if (useHsl) output = hueColor(output, hsl);
        if (lut.preset === "none" || lut.strength === 0) return output;
        const looked = lut.preset === "custom" ? sampleColorCube(customLut!, output) : applyLook(output, lut.preset);
        return output.map((value, index) => clamp(mix(value, looked[index]!, lut.strength / 100))) as RGB;
    };
}

export function gradeColor(color: RGB, params: ColorGradingParams, customLut?: ColorCube): RGB {
    return buildColorTransform(params, customLut)(color);
}

export function buildColorCube(transform: (color: RGB) => RGB, size = 33, title = "影策调色"): ColorCube {
    if (!Number.isInteger(size) || size < 2 || size > 65) throw new Error("3D LUT 尺寸必须在 2–65 之间");
    const values = new Float32Array(size ** 3 * 3);
    const max = size - 1;
    let index = 0;
    // The .cube format advances red first, then green, then blue.
    for (let b = 0; b <= max; b++)
        for (let g = 0; g <= max; g++)
            for (let r = 0; r <= max; r++) {
                values.set(transform([r / max, g / max, b / max]), index);
                index += 3;
            }
    return { title, size, values, domainMin: UNIT_MIN, domainMax: UNIT_MAX };
}

export function cropGeometry(sourceWidth: number, sourceHeight: number, crop: ColorCrop) {
    if (!Number.isInteger(sourceWidth) || !Number.isInteger(sourceHeight) || sourceWidth < 1 || sourceHeight < 1) throw new Error("媒体尺寸无效");
    const rotated = crop.rotation === 90 || crop.rotation === 270;
    let x = crop.x * sourceWidth;
    let y = crop.y * sourceHeight;
    let width = crop.width * sourceWidth;
    let height = crop.height * sourceHeight;
    if (crop.ratio !== "free") {
        const [horizontal, vertical] = crop.ratio === "source" ? [sourceWidth, sourceHeight] : (crop.ratio.split(":").map(Number) as [number, number]);
        const ratio = rotated && crop.ratio !== "source" ? vertical / horizontal : horizontal / vertical;
        if (width / height > ratio) {
            const nextWidth = height * ratio;
            x += (width - nextWidth) / 2;
            width = nextWidth;
        } else {
            const nextHeight = width / ratio;
            y += (height - nextHeight) / 2;
            height = nextHeight;
        }
    }
    return { x, y, width, height, outputWidth: Math.max(1, Math.round(rotated ? height : width)), outputHeight: Math.max(1, Math.round(rotated ? width : height)) };
}
