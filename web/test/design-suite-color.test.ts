import { describe, expect, test } from "bun:test";
import {
    buildColorCube,
    buildColorTransform,
    ColorGradingParamsSchema,
    cropGeometry,
    DEFAULT_COLOR_GRADING,
    encodeCube,
    LUT_PRESETS,
    parseColorGradingResponse,
    parseCube,
    sampleColorCube,
    sampleCurve,
} from "../src/pages/design/modules/suite/color/color-grading";
import { readColorProject } from "../src/pages/design/modules/suite/color/color-media";

const defaults = () => structuredClone(DEFAULT_COLOR_GRADING);
const identityCube = () => buildColorCube((color) => color, 2, "Identity");

describe("专业调色 LUT", () => {
    test(".cube 按红色最快顺序编解码，保留域和标题中的井号", () => {
        const source = { ...identityCube(), title: "Film #4", domainMin: [-1, -1, -1] as [number, number, number] };
        const parsed = parseCube(`\uFEFF${encodeCube(source).replace('"Film #4"', '"Film #4" # note').replaceAll("\n", "\r\n")}`);
        expect(parsed).toEqual(source);
        expect(Array.from(parsed.values.slice(0, 12))).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]);
        expect(sampleColorCube(parsed, [0, -0.5, 0.5])).toEqual([0.5, 0.25, 0.75]);
    });

    test("拒绝一维 LUT、无效浮点数、无效域或错误行数", () => {
        const cube = encodeCube(identityCube());
        expect(() => parseCube(cube.replace("LUT_3D_SIZE", "LUT_1D_SIZE"))).toThrow("3D .cube");
        expect(() => parseCube(cube.replace("0.0000000", "NaN"))).toThrow("有限");
        expect(() => parseCube(cube.replace("DOMAIN_MIN 0 0 0", "DOMAIN_MIN 1 0 0"))).toThrow("小于最大值");
        expect(() => parseCube(cube.replace(/.*\n(?=$)/, ""))).toThrow("行数不匹配");
        expect(() => parseCube(`${cube}0 0 0\n`)).toThrow("多余颜色行");
    });

    test("自定义 LUT 强度混合及内置预设真实映射", () => {
        const inverted = buildColorCube(([r, g, b]) => [1 - r, 1 - g, 1 - b], 2);
        const params = defaults();
        params.lut = { preset: "custom", strength: 50 };
        expect(buildColorTransform(params, inverted)([0, 0.25, 1])).toEqual([0.5, 0.5, 0.5]);
        expect(() => buildColorTransform(params)).toThrow("缺少自定义 LUT");
        expect(Object.keys(LUT_PRESETS).filter((name) => name !== "none" && name !== "custom").length).toBeGreaterThanOrEqual(8);
        params.lut = { preset: "monochrome", strength: 100 };
        const [r, g, b] = buildColorTransform(params)([1, 0.3, 0.2]);
        expect(r).toBeCloseTo(g);
        expect(g).toBeCloseTo(b);
    });
});

describe("专业调色数学与工程", () => {
    test("无调整保持源颜色，曝光按线性光计量，明暗和色轮互相独立", () => {
        const params = defaults();
        const neutral = buildColorTransform(params)([0.25, 0.5, 0.75]);
        expect(neutral).toEqual([0.25, 0.5, 0.75]);
        params.basic.exposure = 1;
        const [exposed] = buildColorTransform(params)([0.25, 0.25, 0.25]);
        expect(exposed).toBeCloseTo(0.352, 2);
        params.basic.exposure = 0;
        params.basic.shadows = 35;
        params.wheels.gain.rgb = [40, 0, 0];
        const [shadow, g] = buildColorTransform(params)([0.1, 0.1, 0.1]);
        const [lit, litG] = buildColorTransform(params)([0.7, 0.7, 0.7]);
        expect(g - 0.1).toBeGreaterThan(litG - 0.7);
        expect(lit - litG).toBeGreaterThan(shadow - g);
    });

    test("曲线通过控制点且不超调，红色 HSL 可独立转移色相", () => {
        const params = defaults();
        params.curves.r = [
            [0, 0],
            [0.5, 0.8],
            [1, 1],
        ];
        expect(sampleCurve(params.curves.r, 0.5)).toBeCloseTo(0.8);
        expect(sampleCurve(params.curves.r, 0.75)).toBeWithin(0.8, 1);
        const [r, g, b] = buildColorTransform(params)([0.5, 0.5, 0.5]);
        expect(r).toBeCloseTo(0.8);
        expect(g).toBeCloseTo(0.5);
        expect(b).toBeCloseTo(0.5);
        params.curves = defaults().curves;
        params.hsl.red.hue = 120;
        expect(buildColorTransform(params)([1, 0, 0])).toEqual([0, 1, 0]);
        expect(buildColorTransform(params)([0, 0, 1])).toEqual([0, 0, 1]);
    });

    test("90° 旋转保持裁剪后指定画幅，检查小影 JSON 完整性", () => {
        const params = defaults();
        params.crop = { ...params.crop, rotation: 90, ratio: "9:16", flipH: true };
        expect(cropGeometry(1920, 1080, params.crop)).toEqual({ x: 0, y: 0, width: 1920, height: 1080, outputWidth: 1080, outputHeight: 1920 });
        expect(parseColorGradingResponse(`\`\`\`json\n${JSON.stringify(params)}\n\`\`\``)).toEqual(params);
        expect(() => ColorGradingParamsSchema.parse({ ...params, basic: { ...params.basic, exposure: "2" } })).toThrow("exposure");
        expect(() => ColorGradingParamsSchema.parse({ ...params, crop: { ...params.crop, x: 0.1 } })).toThrow("裁剪宽度");
        expect(() => parseColorGradingResponse(JSON.stringify({ ...params, lut: { preset: "custom", strength: 50 } }))).toThrow("内置 LUT");
    });

    test("工程只保留有效资源引用和参数，缺失自定义 LUT 时明确失败", () => {
        const params = defaults();
        const source = { name: "原图", kind: "image", storageKey: "resource:source", preview: "data:image/png;base64,AA" };
        expect(readColorProject({ params, source }).source).toEqual({ name: "原图", kind: "image", storageKey: "resource:source" });
        expect(() => readColorProject({ params, source: { ...source, storageKey: "resource:data:image/png;base64,AA" } })).toThrow("素材引用");
        params.lut = { preset: "custom", strength: 100 };
        expect(() => readColorProject({ params, source })).toThrow("自定义 LUT");
        expect(readColorProject({ params, source, customLut: { name: "测试", storageKey: "resource:lut" } }).customLut?.storageKey).toBe("resource:lut");
    });
});
