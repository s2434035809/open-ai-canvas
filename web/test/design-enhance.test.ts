import { describe, expect, test } from "bun:test";

import { MAX_LAYER_PIXELS } from "../src/lib/canvas/canvas-image-layers";
import {
    DEFAULT_ENHANCE_SETTINGS,
    LOCAL_ENHANCE_LABEL,
    enhanceComparisonLayout,
    enhanceDocumentInput,
    enhanceFileExtension,
    enhancePrompt,
    enhanceScaleSteps,
    enhanceTargetSize,
    enhanceVideoTargetSize,
    fitEnhanceView,
    panEnhanceView,
    readEnhanceProject,
    storedEnhanceMedia,
    validateEnhanceSource,
    validateEnhanceTarget,
    zoomEnhanceView,
    type EnhanceMediaInfo,
    type EnhanceProject,
} from "../src/pages/design/modules/enhance/enhance-model";

const image: EnhanceMediaInfo = { kind: "image", name: "春日原图.png", mimeType: "image/png", width: 1600, height: 900, bytes: 1024 * 1024 };
const video: EnhanceMediaInfo = { kind: "video", name: "短片.mp4", mimeType: "video/mp4", width: 1920, height: 1080, bytes: 12 * 1024 * 1024, durationMs: 30_000 };

function project(): EnhanceProject {
    return {
        version: 1,
        source: storedEnhanceMedia({ ...image, storageKey: "resource:original" }),
        result: storedEnhanceMedia({ ...image, name: "春日原图_enhanced.png", width: 3200, height: 1800, storageKey: "resource:enhanced" }),
        settings: { ...DEFAULT_ENHANCE_SETTINGS, engine: "local" },
        method: "local",
        completedAt: "2026-11-20T10:00:00.000Z",
    };
}

describe("高清增强目标尺寸", () => {
    test("倍率保持横竖图原比例，对半像素取最接近整数", () => {
        expect(enhanceTargetSize(1600, 900, "1.5x")).toEqual({ width: 2400, height: 1350 });
        expect(enhanceTargetSize(901, 1601, "1.5x")).toEqual({ width: 1352, height: 2402 });
        expect(enhanceTargetSize(128, 256, "2x")).toEqual({ width: 256, height: 512 });
        expect(enhanceTargetSize(200, 300, "4x")).toEqual({ width: 800, height: 1200 });
    });

    test("2K 和 4K 以长边计算，不拉伸或裁切素材", () => {
        expect(enhanceTargetSize(1600, 900, "2K")).toEqual({ width: 2048, height: 1152 });
        expect(enhanceTargetSize(900, 1600, "4K")).toEqual({ width: 2304, height: 4096 });
        expect(enhanceTargetSize(0, 900, "2K")).toEqual({ width: 0, height: 0 });
        expect(enhanceTargetSize(Number.NaN, 900, "2K")).toEqual({ width: 0, height: 0 });
    });

    test("视频使用协议短边档位并输出偶数编码尺寸", () => {
        expect(enhanceVideoTargetSize(1920, 1080, 2160)).toEqual({ width: 3840, height: 2160 });
        expect(enhanceVideoTargetSize(1080, 1920, 1440)).toEqual({ width: 1440, height: 2560 });
        const odd = enhanceVideoTargetSize(853, 479, 1080);
        expect(odd.height).toBe(1080);
        expect(odd.width % 2).toBe(0);
        expect(Math.abs(odd.width / odd.height - 853 / 479)).toBeLessThan(0.002);
    });

    test("本机插值限制真实像素预算，AI 请求的目标不伪装为本机支持", () => {
        expect(validateEnhanceTarget({ width: 4096, height: 4096 }, true)).toBe("");
        expect(4096 * 4096).toBe(MAX_LAYER_PIXELS);
        expect(validateEnhanceTarget({ width: 8192, height: 4608 }, true)).toContain("1600 万像素");
        expect(validateEnhanceTarget({ width: 8192, height: 4608 }, false)).toBe("");
        expect(validateEnhanceTarget({ width: 0, height: 0 }, false)).toContain("导入素材");
    });

    test("大倍率分多步生成高质量栅格，缩小也逐级处理", () => {
        expect(enhanceScaleSteps({ width: 320, height: 180 }, { width: 2560, height: 1440 })).toEqual([
            { width: 640, height: 360 },
            { width: 1280, height: 720 },
            { width: 2560, height: 1440 },
        ]);
        expect(enhanceScaleSteps({ width: 4096, height: 2048 }, { width: 1024, height: 512 })).toEqual([
            { width: 2048, height: 1024 },
            { width: 1024, height: 512 },
        ]);
        expect(() => enhanceScaleSteps({ width: 1024, height: 1024 }, { width: 8192, height: 8192 })).toThrow("1600 万像素");
    });
});

describe("高清增强提交预校验", () => {
    test("接受边界尺寸与文件大小，拒绝不支持格式和超限图片", () => {
        expect(validateEnhanceSource(image)).toEqual([]);
        expect(validateEnhanceSource({ ...image, width: 128, height: 4096, bytes: 20 * 1024 * 1024 })).toEqual([]);
        for (const mimeType of ["image/gif", "image/svg+xml"]) expect(validateEnhanceSource({ ...image, mimeType })).toContain("图片仅支持 JPG、PNG、WebP");
        expect(validateEnhanceSource({ ...image, width: 127 })).toContain("图片每边必须在 128–4096 px 之间");
        expect(validateEnhanceSource({ ...image, height: 4097 })).toContain("图片每边必须在 128–4096 px 之间");
        expect(validateEnhanceSource({ ...image, bytes: 20 * 1024 * 1024 + 1 })).toContain("图片不能超过 20 MiB");
        expect(validateEnhanceSource({ ...image, width: Number.NaN, bytes: 0 })).toEqual(["无法读取素材的真实尺寸，请重新导入", "素材内容为空"]);
    });

    test("视频按实际时长、4K、128MiB 和已知帧率限制校验", () => {
        expect(validateEnhanceSource(video)).toEqual([]);
        expect(validateEnhanceSource({ ...video, width: 3840, height: 2160, durationMs: 60_000, bytes: 128 * 1024 * 1024, fps: 60 })).toEqual([]);
        expect(validateEnhanceSource({ ...video, mimeType: "video/quicktime" })).toContain("视频仅支持 MP4、WebM");
        expect(validateEnhanceSource({ ...video, durationMs: 60_001 })).toContain("视频不能超过 60 秒");
        expect(validateEnhanceSource({ ...video, durationMs: undefined })).toContain("无法读取视频时长");
        expect(validateEnhanceSource({ ...video, bytes: 128 * 1024 * 1024 + 1 })).toContain("视频不能超过 128 MiB");
        expect(validateEnhanceSource({ ...video, width: 4096, height: 2304 })).toContain("源视频分辨率不能超过 4K");
        expect(validateEnhanceSource({ ...video, fps: 61 })).toContain("视频帧率必须在 1–60 fps 之间");
        // Browser metadata does not provide fps; unknown input is left to the real processing protocol.
        expect(validateEnhanceSource({ ...video, fps: undefined })).toEqual([]);
    });

    test("提示词传递真实增强约束，文件后缀与所选编码一致", () => {
        const prompt = enhancePrompt({ ...DEFAULT_ENHANCE_SETTINGS, strength: "detail", faceRestore: true }, { width: 3200, height: 1800 });
        expect(prompt).toContain("3200 × 1800");
        expect(prompt).toContain("不裁切");
        expect(prompt).toContain("保持结构和主体身份一致");
        expect(prompt).toContain("压缩伪影");
        expect(prompt).toContain("谨慎修复面部细节");
        expect(enhanceFileExtension("jpeg")).toBe("jpg");
        expect(enhanceFileExtension("webp")).toBe("webp");
    });
});

describe("增强前后同步对比", () => {
    test("分界限制在舞台内，空格临时切原图不改动分屏位置", () => {
        expect(enhanceComparisonLayout("split", -20, false)).toEqual({ mode: "split", split: 0, beforeClip: "inset(0 100% 0 0)" });
        expect(enhanceComparisonLayout("split", 140, false)).toEqual({ mode: "split", split: 100, beforeClip: "inset(0 0% 0 0)" });
        expect(enhanceComparisonLayout("side", 36, true)).toEqual({ mode: "original", split: 36, beforeClip: "inset(0 64% 0 0)" });
        expect(enhanceComparisonLayout("side", 36, false).mode).toBe("side");
    });

    test("缩放和平移用同一坐标状态，限制400%，适应时重置位移", () => {
        const initial = fitEnhanceView(3200, 1800, 832, 632);
        expect(initial).toEqual({ zoom: 0.25, x: 0, y: 0 });
        const moved = panEnhanceView(initial, 40, -20);
        expect(moved).toEqual({ zoom: 0.25, x: 40, y: -20 });
        expect(zoomEnhanceView(moved, 0.5)).toEqual({ zoom: 0.5, x: 80, y: -40 });
        expect(zoomEnhanceView(moved, 10)).toEqual({ zoom: 4, x: 640, y: -320 });
        expect(fitEnhanceView(3200, 1800, 832, 632)).toEqual(initial);
        expect(initial.x).toBe(0);
    });
});

describe("增强历史项目", () => {
    test("仅保存资源引用与参数；排除URL、Blob和Base64扩展属性", () => {
        const state = project();
        Object.assign(state.source, { dataUrl: "data:image/png;base64,UNSAVED", url: "blob:temporary", blob: new Blob(["raw pixels"]) });
        Object.assign(state.settings, { channels: [{ apiKey: "must-not-persist" }], imageData: "data:image/png;base64,NOT-SERIALIZABLE" });
        const saved = enhanceDocumentInput(state);
        const json = JSON.stringify(saved);
        expect(saved.doc.metadata?.subModule).toBe("enhance");
        expect(saved.doc.pages[0]).toMatchObject({ width: 3200, height: 1800, background: "transparent", elements: [] });
        expect(json).toContain("resource:original");
        expect(json).toContain("resource:enhanced");
        expect(json).not.toContain("data:image");
        expect(json).not.toContain("blob:temporary");
        expect(json).not.toContain("must-not-persist");
        expect(saved.description).toBe(LOCAL_ENHANCE_LABEL);
        expect(readEnhanceProject(saved.doc)).toEqual(project());
    });

    test("缺少服务端引用不能伪造成功记录", () => {
        expect(() => storedEnhanceMedia(image)).toThrow("尚未上传");
        expect(() => storedEnhanceMedia({ ...image, storageKey: "blob:temporary" })).toThrow("尚未上传");
        expect(() => storedEnhanceMedia({ ...image, storageKey: "resource:" })).toThrow("尚未上传");
    });

    test("视频历史保留真实尺寸、时长和所选输出帧率", () => {
        const state = project();
        state.source = storedEnhanceMedia({ ...video, storageKey: "resource:video-original" });
        state.result = storedEnhanceMedia({ ...video, width: 3840, height: 2160, storageKey: "resource:video-output" });
        state.settings = { ...DEFAULT_ENHANCE_SETTINGS, fps: 30, videoResolution: "4k", model: "system::upscale" };
        state.method = "ai";
        expect(readEnhanceProject(enhanceDocumentInput(state).doc)).toEqual(state);
    });

    test("历史错误类型、损坏参数和不匹配媒体拒绝加载", () => {
        const doc = enhanceDocumentInput(project()).doc;
        doc.metadata!.subModule = "art";
        expect(() => readEnhanceProject(doc)).toThrow("不是可读取的增强记录");
        doc.metadata!.subModule = "enhance";
        const stored = doc.metadata!.enhanceProject as EnhanceProject;
        stored.settings.fps = 120;
        expect(() => readEnhanceProject(doc)).toThrow("输出帧率无效");
        delete stored.settings.fps;
        stored.result.kind = "video";
        expect(() => readEnhanceProject(doc)).toThrow("类型不一致");
    });
});
