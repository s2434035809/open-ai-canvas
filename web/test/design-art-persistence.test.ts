import { describe, expect, test } from "bun:test";

import { createDesignDocument } from "../src/lib/design/document";
import { createDesignStore, currentDesignPage } from "../src/lib/design/store";
import {
    applyArtAssistantEvent,
    applyArtDefaultStyle,
    artboardFitZoom,
    artboardPointFromClient,
    artExportExtension,
    artGenerationDraftFromTask,
    artPageFromLayersHandoff,
    createArtSaveInput,
    isArtSnapshotCurrent,
    partitionArtHandoffItems,
    safeArtExportName,
    snapArtElementPosition,
    ART_DESCRIPTION,
    type ArtComment,
    type ArtDoodle,
} from "../src/pages/design/modules/art/design-art-persistence";

describe("创意画板自适应缩放", () => {
    test("按实测舞台尺寸为画板保留四周 48px 的安全边距", () => {
        const zoom = artboardFitZoom({ width: 760, height: 864 }, { width: 1080, height: 1080 });
        expect(zoom).toBeCloseTo(664 / 1080);
        expect(1080 * zoom).toBeLessThanOrEqual(760 - 96);
        expect(1080 * zoom).toBeLessThanOrEqual(864 - 96);
    });

    test("竖版画板受高度约束，极大或极小舞台限制在 35% 到 85%", () => {
        expect(artboardFitZoom({ width: 1100, height: 864 }, { width: 1080, height: 1920 })).toBeCloseTo(0.4);
        expect(artboardFitZoom({ width: 2400, height: 1600 }, { width: 1080, height: 1080 })).toBe(0.85);
        expect(artboardFitZoom({ width: 360, height: 640 }, { width: 1080, height: 1080 })).toBe(0.35);
    });
});

describe("创意画板默认风格", () => {
    test("将非空默认风格添加到图片提示词和小影提示词", () => {
        expect(applyArtDefaultStyle("  春日庭院海报  ", "柔和自然光、低饱和配色")).toBe("风格要求：柔和自然光、低饱和配色\n\n春日庭院海报");
    });

    test("忽略空白风格并支持空提示词", () => {
        expect(applyArtDefaultStyle("  保持构图  ", "  ")).toBe("保持构图");
        expect(applyArtDefaultStyle("  ", "水墨风")).toBe("风格要求：水墨风");
    });
});

describe("创意画板跨模块素材传递", () => {
    test("带来源的图片、视频与多图层可插入画布，音频和缺少来源的素材保留待处理", () => {
        const items = [
            { kind: "image", id: "image-1", storageKey: "resource:image-1" },
            { kind: "video", id: "video-1", url: "/video.mp4" },
            { kind: "layers", id: "layers-1", layers: [{ id: "layer-1", dataUrl: "data:image/png;base64,AA==" }] },
            { kind: "audio", id: "audio-1", storageKey: "resource:audio-1" },
            { kind: "image", id: "image-missing" },
            { kind: "layers", id: "layers-incomplete", layers: [{ id: "layer-missing" }] },
        ] as const;
        const result = partitionArtHandoffItems(items as never);

        expect(result.insertable.map((item) => item.kind)).toEqual(["image", "video", "layers"]);
        expect(result.deferred.map((item) => item.id)).toEqual(["audio-1", "image-missing", "layers-incomplete"]);
    });

    test("preserves independent layers at exact scale and commits the group as one undo step", () => {
        const store = createDesignStore();
        const original = createDesignDocument("已有画板");
        store.getState().loadDocument(original, { remoteId: "art-project", revision: 7 });
        const page = artPageFromLayersHandoff({
            kind: "layers",
            width: 1600,
            height: 900,
            layers: [
                { id: "editing-id", name: "背景", storageKey: "resource:background", width: 1600, height: 900 },
                { name: "人物", storageKey: "resource:foreground", width: 1600, height: 900, metadata: { x: -17, y: 36, opacity: 0.6, visible: false } },
            ],
        });
        expect(store.getState().addLayerPage(page)).toBe(true);
        expect(store.getState().document!.pages).toHaveLength(2);
        expect(currentDesignPage(store.getState())).toMatchObject({ width: 1600, height: 900, background: "transparent" });
        expect(page.elements[0]).toMatchObject({ kind: "image", name: "背景", assetId: "background", x: 0, y: 0, width: 1600, height: 900, zIndex: 1 });
        expect(page.elements[1]).toMatchObject({ name: "人物", x: -17, y: 36, opacity: 0.6, hidden: true, zIndex: 2 });
        expect(store.getState()).toMatchObject({ dirty: true, remoteId: "art-project", revision: 7 });
        expect(store.getState().past).toHaveLength(1);
        store.getState().undo();
        expect(store.getState().document).toEqual(original);
        store.getState().redo();
        expect(store.getState().document!.pages[1]).toEqual(page);
    });

    test("invalid layer groups fail before inserting any page or modifying history", () => {
        const store = createDesignStore();
        store.getState().loadDocument(createDesignDocument());
        expect(() =>
            store.getState().addLayerPage(
                artPageFromLayersHandoff({
                    kind: "layers",
                    width: 600,
                    height: 400,
                    layers: [
                        { storageKey: "resource:first", width: 600, height: 400 },
                        { name: "丢失资源", width: 600, height: 400 },
                    ],
                }),
            ),
        ).toThrow("图层 2");
        expect(store.getState().document!.pages).toHaveLength(1);
        expect(store.getState().past).toEqual([]);
        expect(store.getState().dirty).toBe(false);
    });
});

describe("创意画板持久化", () => {
    test("云端保存输入携带 art 子模块元数据、评论、涂鸦和准确画板数", () => {
        const document = createDesignDocument("春季海报", "4:5");
        document.metadata = { subModule: "art", defaultStyle: "电影感暖色" };
        const comments: ArtComment[] = [{ id: "comment-1", pageId: document.pages[0].id, x: 18, y: 24, text: "标题留白", createdAt: "2026-01-02T03:04:05.000Z" }];
        const doodles: ArtDoodle[] = [
            {
                id: "stroke-1",
                pageId: document.pages[0].id,
                points: [
                    { x: 1, y: 2 },
                    { x: 4, y: 8 },
                ],
                color: "var(--user-ink)",
                width: 3,
            },
        ];

        const input = createArtSaveInput(document, comments, doodles);

        expect(input.title).toBe("春季海报");
        expect(input.description).toBe(ART_DESCRIPTION);
        expect(input.coverUrl).toBe("");
        expect(input.pageCount).toBe(1);
        expect(input.doc.metadata).toEqual({ subModule: "art", defaultStyle: "电影感暖色", comments, doodles });
        expect(input.doc.pages[0].width).toBe(1080);
        expect(input.doc.pages[0].height).toBe(1350);
        expect(document.metadata).toEqual({ subModule: "art", defaultStyle: "电影感暖色" });
    });

    test("快照只有文档、评论、涂鸦引用均未变化时才可视为当前", () => {
        const document = createDesignDocument("快照稿");
        const comments: ArtComment[] = [];
        const doodles: ArtDoodle[] = [];
        const current = { document, comments, doodles };

        expect(isArtSnapshotCurrent(document, comments, doodles, current)).toBe(true);
        expect(isArtSnapshotCurrent(document, comments, doodles, { ...current, comments: [] })).toBe(false);
        expect(isArtSnapshotCurrent(document, comments, doodles, { ...current, document: { ...document } })).toBe(false);
    });
});

describe("创意画板导出文件名", () => {
    test("根据所选格式给出受支持的后缀", () => {
        expect(artExportExtension("png")).toBe("png");
        expect(artExportExtension("jpeg")).toBe("jpg");
        expect(artExportExtension("webp")).toBe("webp");
    });

    test("清理跨平台不兼容字符并为空标题提供名称", () => {
        expect(safeArtExportName("海报/夏日:07?")).toBe("海报-夏日-07-");
        expect(safeArtExportName("   ")).toBe("设计稿");
    });
});

describe("创意画板坐标与吸附", () => {
    test("按画板可视边界和缩放转换指针坐标", () => {
        expect(artboardPointFromClient({ x: 370, y: 260 }, { left: 250, top: 100 }, 2)).toEqual({ x: 60, y: 80 });
        expect(artboardPointFromClient({ x: 10, y: 20 }, { left: 0, top: 0 }, 0)).toEqual({ x: 10, y: 20 });
    });

    test("吸附画板与邻近图层的边缘/中心并返回参考线", () => {
        const result = snapArtElementPosition({ x: 98, y: 100, width: 100, height: 50, pageWidth: 500, pageHeight: 400, elementId: "moving" }, [{ id: "neighbor", x: 200, y: 100, width: 100, height: 50 }]);
        expect(result).toEqual({ x: 100, y: 100, guides: { vertical: [200], horizontal: [100] } });
    });

    test("忽略隐藏層和被拖动元素，并保留超出阈值的位置", () => {
        const result = snapArtElementPosition({ x: 77, y: 89, width: 40, height: 30, pageWidth: 500, pageHeight: 400, elementId: "moving" }, [
            { id: "moving", x: 0, y: 0, width: 40, height: 30 },
            { id: "hidden", x: 77, y: 89, width: 40, height: 30, hidden: true },
        ]);
        expect(result).toEqual({ x: 77, y: 89, guides: { vertical: [], horizontal: [] } });
    });
});

describe("创意画板失败任务重新编辑", () => {
    test("回填视频任务提示词并优先沿用当前仍可用的任务模型", () => {
        expect(
            artGenerationDraftFromTask(
                { type: "canvas_video", previewKind: "video", prompt: "雨夜街头缓慢推镜", model: "video-current" },
                { image: ["image-current"], video: ["video-current", "video-next"] },
                { image: "image-current", video: "video-next" },
            ),
        ).toEqual({ mode: "video", prompt: "雨夜街头缓慢推镜", model: "video-current" });
    });

    test("不再可用的任务模型回退到后台当前配置模型，再回退到该能力首个模型", () => {
        const models = { image: ["image-available"], video: ["video-available"] };
        expect(artGenerationDraftFromTask({ type: "canvas_image", prompt: "新春主视觉", model: "removed-model" }, models, { image: "image-available", video: "video-available" })).toEqual({ mode: "image", prompt: "新春主视觉", model: "image-available" });
        expect(artGenerationDraftFromTask({ type: "canvas_image", prompt: "新春主视觉", model: "removed-model" }, models, { image: "removed-config", video: "video-available" })).toEqual({ mode: "image", prompt: "新春主视觉", model: "image-available" });
    });

    test("没有可用模型时保留提示词而不虚构模型", () => {
        expect(artGenerationDraftFromTask({ type: "canvas_video", prompt: "海边日落", model: "old-model" }, { image: [], video: [] }, { image: "", video: "" })).toEqual({ mode: "video", prompt: "海边日落", model: "" });
    });
});

describe("创意画板 Agent 气泡合并", () => {
    const turnId = "turn-1";

    test("同一轮的 assistant 事件原地更新，不再追加新气泡", () => {
        let items = applyArtAssistantEvent([], turnId, { kind: "assistant", text: "正在生成" });
        items = applyArtAssistantEvent(items, turnId, { kind: "assistant", text: "正在生成草稿" });
        items = applyArtAssistantEvent(items, turnId, { kind: "assistant", text: "最终回复" });
        expect(items).toEqual([{ id: "turn-1:assistant", role: "assistant", text: "最终回复" }]);
    });

    test("reasoning 按固定 id 原地更新，不覆盖 assistant", () => {
        let items = applyArtAssistantEvent([], turnId, { kind: "assistant", text: "回复" });
        items = applyArtAssistantEvent(items, turnId, { kind: "reasoning", text: "思考中" });
        items = applyArtAssistantEvent(items, turnId, { kind: "reasoning", text: "思考完成" });
        expect(items.map((item) => [item.id, item.role, item.text])).toEqual([
            ["turn-1:assistant", "assistant", "回复"],
            ["turn-1:reasoning", "reasoning", "思考完成"],
        ]);
    });

    test("工具步骤按 toolName 原地更新状态，started 不会被 completed 追加覆盖", () => {
        let items = applyArtAssistantEvent([], turnId, { kind: "tool", toolName: "canvas_insert", status: "started" });
        items = applyArtAssistantEvent(items, turnId, { kind: "tool", toolName: "canvas_insert", status: "completed" });
        expect(items).toEqual([{ id: "turn-1:tool:canvas_insert", role: "tool", text: "canvas_insert · completed" }]);
    });

    test("空文本事件不产生新气泡", () => {
        const items = applyArtAssistantEvent([], turnId, { kind: "assistant", text: "" });
        expect(items).toEqual([]);
    });

    test("不同轮次的 assistant 各自独占一个气泡", () => {
        let items = applyArtAssistantEvent([], "turn-1", { kind: "assistant", text: "第一轮" });
        items = applyArtAssistantEvent(items, "turn-2", { kind: "assistant", text: "第二轮" });
        expect(items).toEqual([
            { id: "turn-1:assistant", role: "assistant", text: "第一轮" },
            { id: "turn-2:assistant", role: "assistant", text: "第二轮" },
        ]);
    });
});
