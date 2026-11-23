import { describe, expect, test } from "bun:test";
import type { ImageParameter } from "../src/lib/image-parameters";
import type { RunningHubWorkflow, WorkflowFieldMapping } from "../src/stores/use-config-store";
import { createDesignProjectInput } from "../src/pages/design/shared/design-project";
import { APP_CATEGORIES, filterSuiteCatalog, ONLINE_TOOLS, runningHubApps, SUITE_APPS, SUITE_WORKFLOWS, WORKFLOW_CATEGORIES, type SuiteInputSlot } from "../src/pages/design/modules/suite/suite-catalog";
import { readSuiteMedia, type SuiteMedia } from "../src/pages/design/modules/suite/suite-media-model";
import { newSuiteRunnerState, readSuiteRunnerState, suiteAppSlots, suiteTaskPrompt, suiteTaskTool, validateSuiteInputSlots } from "../src/pages/design/modules/suite/suite-runner-model";
import { resolveDesignSuiteRoute } from "../src/pages/design/modules/suite/suite-routes";
import {
    nextRealtimeSeed,
    newRealtimeProject,
    readRealtimeProject,
    REALTIME_DEBOUNCE_MS,
    REALTIME_EXAMPLES,
    REALTIME_RATIOS,
    REALTIME_STYLES,
    realtimePrompt,
    realtimeSize,
    createRealtimeScheduler,
    validateRealtimeParams,
    type RealtimeShape,
} from "../src/pages/design/modules/suite/realtime-model";
import { realtimeHit, realtimeModelParameters } from "../src/pages/design/modules/suite/realtime-canvas";

const media = (kind: SuiteMedia["kind"] = "image", id = "source"): SuiteMedia => ({ kind, name: `${id}.${kind === "image" ? "png" : kind === "video" ? "mp4" : "mp3"}`, storageKey: `resource:${id}` });
const field = (patch: Partial<WorkflowFieldMapping>): WorkflowFieldMapping => ({ nodeId: "1", fieldName: "input", ...patch });

describe("创意套件目录、筛选与路由", () => {
    test("内置应用及工作流覆盖真实生成能力和有效素材槽", () => {
        expect(SUITE_APPS.length).toBeGreaterThanOrEqual(16);
        expect(SUITE_WORKFLOWS.length).toBeGreaterThanOrEqual(12);
        for (const catalog of [SUITE_APPS, SUITE_WORKFLOWS]) {
            expect(new Set(catalog.map((entry) => entry.id)).size).toBe(catalog.length);
            for (const entry of catalog) {
                expect(entry.source).toBe("yingce-preset");
                expect(entry.instruction.trim().length).toBeGreaterThan(10);
                expect(["image", "video", "audio"]).toContain(entry.mode);
                expect([...APP_CATEGORIES, ...WORKFLOW_CATEGORIES]).toContain(entry.category);
                expect(new Set(entry.slots.map((slot) => slot.key)).size).toBe(entry.slots.length);
                expect(entry.slots.length).toBeLessThanOrEqual(3);
            }
        }
        expect(SUITE_WORKFLOWS.every((entry) => entry.slots.length >= 1)).toBe(true);
        expect(SUITE_APPS.find((entry) => entry.id === "title-clip")?.promptRequired).toBe(true);
        expect(SUITE_APPS.find((entry) => entry.id === "video-restyle")?.videoOperation).toBe("video_edit");
    });

    test("搜索、分类、收藏和使用次数排序可以组合且不改变源目录", () => {
        const original = SUITE_APPS.map((entry) => entry.id);
        expect(filterSuiteCatalog(SUITE_APPS, { query: "  老照片 " }).map((entry) => entry.id)).toEqual(["restore-photo"]);
        expect(filterSuiteCatalog(SUITE_APPS, { category: "风格转换" }).every((entry) => entry.category === "风格转换")).toBe(true);
        expect(filterSuiteCatalog(SUITE_APPS, { category: "图像编辑", favorites: ["product-retouch", "concept-art"] }).map((entry) => entry.id)).toEqual(["product-retouch"]);
        expect(filterSuiteCatalog(SUITE_APPS, { favorites: [] })).toEqual([]);
        expect(
            filterSuiteCatalog(SUITE_APPS, { sort: "used", usage: { "detail-rebuild": 8, "restore-photo": 3 } })
                .slice(0, 2)
                .map((entry) => entry.id),
        ).toEqual(["detail-rebuild", "restore-photo"]);
        expect(filterSuiteCatalog(SUITE_APPS, { sort: "recent" }).map((entry) => entry.id)).toEqual([...original].reverse());
        expect(filterSuiteCatalog(SUITE_WORKFLOWS, { category: "全部分类" })).toHaveLength(SUITE_WORKFLOWS.length);
        expect(filterSuiteCatalog(SUITE_APPS, { query: "does not exist" })).toEqual([]);
        expect(SUITE_APPS.map((entry) => entry.id)).toEqual(original);
    });

    test("RunningHub 只有获准启用后才聚合，去重时区分应用与工作流", () => {
        const workflows: RunningHubWorkflow[] = [
            { workflowId: " 100 ", title: "动作迁移", capability: "video" },
            { workflowId: "100", title: "重复工作流", capability: "image" },
            { workflowId: "100", kind: "app", capability: "audio", webappId: "语音工作台" },
            { workflowId: " ", title: "未配置" },
            { workflowId: "200" },
        ];
        expect(runningHubApps(workflows, false)).toEqual([]);
        const apps = runningHubApps(workflows, true, "video");
        expect(apps.map((app) => app.id)).toEqual(["rh-workflow-100", "rh-app-100", "rh-workflow-200"]);
        expect(apps.map((app) => app.mode)).toEqual(["video", "audio", "video"]);
        expect(apps.map((app) => app.title)).toEqual(["动作迁移", "语音工作台", "200"]);
        expect(apps[0]?.category).toBe("图生视频");
        expect(apps[1]?.category).toBe("音频");
        expect(filterSuiteCatalog([...SUITE_APPS, ...apps], { query: "runninghub" })).toHaveLength(3);
        expect(workflows[0]?.workflowId).toBe(" 100 ");
    });

    test("四种在线工具、Craft 编辑器与快捷入口解析到真实页面", () => {
        expect(ONLINE_TOOLS).toEqual(["ai-apps", "realtime", "color", "workflow"]);
        for (const tool of ONLINE_TOOLS) expect(resolveDesignSuiteRoute(tool, "item-1")).toEqual({ tool, itemId: "item-1", href: undefined });
        for (const tool of [
            "craft-ppt",
            "craft-word",
            "craft-excel",
            "craft-pdf",
            "craft-cad",
            "craft-indesign",
            "craft-after-effects",
            "craft-photoshop",
            "craft-figma",
            "craft-illustrator",
            "craft-lightroom",
            "craft-premiere",
            "craft-audition",
        ]) {
            expect(resolveDesignSuiteRoute(tool).tool).toBe(tool);
            expect(resolveDesignSuiteRoute(tool).href).toBeUndefined();
        }
        for (const slug of [undefined, "unknown", "__proto__"]) expect(resolveDesignSuiteRoute(slug).href).toBe("/plugins/design/suite/ai-apps");
    });
});

describe("工作流输入、任务记录与工程参数", () => {
    const runningHub = () =>
        runningHubApps(
            [
                {
                    workflowId: "77",
                    fields: [
                        field({ source: "referenceImage", sourceIndex: 0, label: "人物", required: false }),
                        field({ nodeId: "2", source: "referenceImage", sourceIndex: 0, required: true }),
                        field({ source: "referenceImage", sourceIndex: 1, label: "环境", required: false }),
                        field({ source: "referenceVideo", label: "动作" }),
                        field({ source: "referenceAudio", label: "配音", required: false }),
                        field({ source: "mask", label: "蒙版", required: false }),
                        field({ source: "referenceImage", sourceIndex: 2, enabled: false }),
                        field({ source: "prompt" }),
                    ],
                },
            ],
            true,
        )[0]!;

    test("RunningHub 素材映射按 sourceIndex 去重，合并必填条件且保留独立蒙版", () => {
        const slots = suiteAppSlots(runningHub());
        expect(slots).toHaveLength(5);
        expect(slots[0]).toMatchObject({ key: "source:referenceImage:0", kind: "image", index: 0, required: true, label: "人物" });
        expect(slots.find((slot) => slot.mask)?.kind).toBe("image");
        expect(slots.filter((slot) => slot.kind === "image" && !slot.mask).map((slot) => slot.index)).toEqual([0, 1]);
        const preset = SUITE_APPS.find((app) => app.id === "try-on")!;
        expect(suiteAppSlots(preset)).toEqual(preset.slots);
        expect(suiteAppSlots(preset)).not.toBe(preset.slots);
    });

    test("必填和素材种类在运行入口验证，跳空序号不会误绑参考图", () => {
        const slots = suiteAppSlots(runningHub());
        expect(() => validateSuiteInputSlots(slots, {})).toThrow("人物");
        expect(() => validateSuiteInputSlots(slots, { "source:referenceImage:0": media(), "source:referenceVideo:0": media() })).toThrow("类型不匹配");
        expect(() => validateSuiteInputSlots(slots, { "source:referenceImage:0": media(), "source:referenceVideo:0": media("video") })).not.toThrow();
        const optional: SuiteInputSlot[] = [0, 1].map((index) => ({ key: `image:${index}`, label: `图片${index}`, kind: "image", index, required: false }));
        expect(() => validateSuiteInputSlots(optional, { "image:1": media() })).toThrow("按顺序");
        expect(() => validateSuiteInputSlots(optional, { "image:0": media(), "image:1": media("image", "second") })).not.toThrow();
    });

    test("素材引用解析剥离预览和 Base64，拒绝伪资源或非法尺寸", () => {
        const source = { ...media(), width: 1920, height: 1080, bytes: 512, mimeType: "image/png", preview: "data:image/png;base64,AA", url: "blob:temporary" };
        expect(readSuiteMedia(source)).toEqual({ ...media(), width: 1920, height: 1080, bytes: 512, mimeType: "image/png" });
        for (const storageKey of ["blob:source", "data:image/png;base64,AA", "resource:../../source", "resource:bad space", "resource:"]) expect(() => readSuiteMedia({ ...source, storageKey })).toThrow("资源引用");
        for (const width of [-1, Infinity, NaN, "100"]) expect(() => readSuiteMedia({ ...source, width })).toThrow("尺寸或时长");
        expect(() => readSuiteMedia({ ...source, kind: "pdf" })).toThrow();
        expect(() => readSuiteMedia({ ...source, name: " " })).toThrow();
    });

    test("工作流工程还原保留运行历史与原素材引用，拒绝非标量参数和损坏历史", () => {
        const state = newSuiteRunnerState("first-last-frame");
        state.inputs = { first: media() };
        state.values = { strength: 0.5, seed: 8, enabled: true, style: "电影" };
        state.history = [{ id: "run-1", createdAt: "2026-11-20T10:00:00.000Z", prompt: "雾中街道", outputs: [media("video", "result")] }];
        expect(readSuiteRunnerState(state)).toEqual(state);
        const restored = readSuiteRunnerState({ ...state, inputs: { first: { ...media(), preview: "data:image/png;base64,AA" } } });
        const input = createDesignProjectInput(
            "suite-workflow",
            "测试工作流",
            restored,
            Object.values(restored.inputs).map((item) => item.storageKey),
        );
        expect(input.doc.metadata).toMatchObject({ subModule: "suite-workflow", projectVersion: 1, storageKeys: ["resource:source"] });
        expect(JSON.stringify(input)).not.toContain("base64");
        expect(() => readSuiteRunnerState({ ...state, values: { nested: {} } })).toThrow("文本、数字和开关");
        expect(() => readSuiteRunnerState({ ...state, values: { invalid: Infinity } })).toThrow();
        expect(() => readSuiteRunnerState({ ...state, seconds: 0 })).toThrow();
        expect(() => readSuiteRunnerState({ ...state, ratio: "2:1" })).toThrow();
        expect(() => readSuiteRunnerState({ ...state, history: [{ ...state.history[0], createdAt: "invalid" }] })).toThrow("运行记录");
        expect(() => readSuiteRunnerState({ ...state, history: [{ ...state.history[0], outputs: [] }] })).toThrow("运行记录");
    });

    test("运行记录只接受当前插件套件 metadata，编辑回填移除系统指令前缀", () => {
        const task = (metadata: unknown) => ({ inputJson: JSON.stringify({ metadata }) });
        expect(suiteTaskTool(task({ pluginId: "design-studio", subModule: "suite", toolId: "restore-photo" }))).toBe("restore-photo");
        for (const metadata of [{ pluginId: "other", subModule: "suite", toolId: "restore-photo" }, { pluginId: "design-studio", subModule: "tv", toolId: "restore-photo" }, { pluginId: "design-studio", subModule: "suite", toolId: 2 }, null])
            expect(suiteTaskTool(task(metadata))).toBe("");
        expect(suiteTaskTool({ inputJson: "not json" })).toBe("");
        const app = SUITE_APPS[0]!;
        expect(suiteTaskPrompt(app, app.instruction)).toBe("");
        expect(suiteTaskPrompt(app, `${app.instruction}\n\n用户要求：自然肤色`)).toBe("自然肤色");
        expect(suiteTaskPrompt(app, "重新描述")).toBe("重新描述");
        expect(suiteTaskPrompt(runningHub(), "原始工作流提示词")).toBe("原始工作流提示词");
    });
});

describe("实时绘制参数、画布和模型能力", () => {
    test("种子锁定可重复，解锁种子及全部画幅尺寸有效", () => {
        const { params } = newRealtimeProject();
        expect(nextRealtimeSeed(params, () => 0.8)).toBe(42);
        expect(nextRealtimeSeed({ ...params, seedLocked: false }, () => 0)).toBe(0);
        expect(nextRealtimeSeed({ ...params, seedLocked: false }, () => 0.5)).toBe(1_073_741_824);
        expect(nextRealtimeSeed({ ...params, seedLocked: false }, () => 1)).toBe(2_147_483_647);
        expect(realtimeSize("16:9")).toEqual({ width: 1024, height: 576 });
        expect(realtimeSize("9:16")).toEqual({ width: 576, height: 1024 });
        for (const ratio of REALTIME_RATIOS) expect(Math.max(...Object.values(realtimeSize(ratio)))).toBe(1024);
        expect(REALTIME_EXAMPLES).toHaveLength(4);
    });

    test("实时参数与绘图工程严格校验，保存内容仅为引用和参数", () => {
        const state = newRealtimeProject();
        const params = validateRealtimeParams({ ...state.params, unknown: "data:image/png;base64,AA" });
        expect(params).toEqual(state.params);
        expect(params).not.toHaveProperty("unknown");
        expect(REALTIME_STYLES).toEqual(["none", "cinematic", "illustration", "watercolor", "product-photo"]);
        expect(validateRealtimeParams({ ...state.params, style: undefined }).style).toBe("none");
        for (const patch of [{ seed: -1 }, { seed: 0.5 }, { seed: 2_147_483_648 }, { strength: NaN }, { strength: 101 }, { auto: "yes" }, { mode: "paint" }, { ratio: "2:1" }, { style: "unknown" }])
            expect(() => validateRealtimeParams({ ...state.params, ...patch })).toThrow();
        const project = readRealtimeProject({ ...state, base: { ...media(), preview: "blob:source" }, results: [media("image", "result")], shapes: [{ id: "brush-1", type: "brush", color: "#112233", width: 8, points: [{ x: 1, y: 5 }] }] });
        expect(project.base).toEqual(media());
        expect(readRealtimeProject({ ...state, params: { ...state.params, style: undefined } }).params.style).toBe("none");
        const input = createDesignProjectInput("suite-realtime", "绘画测试", project, [project.base!.storageKey, ...project.results.map((item) => item.storageKey)]);
        expect(input.doc.metadata?.subModule).toBe("suite-realtime");
        expect(JSON.stringify(input)).not.toContain("blob:");
        expect(() => readRealtimeProject({ ...state, background: "red" })).toThrow();
        expect(() => readRealtimeProject({ ...state, base: media("video") })).toThrow("图片");
        expect(() => readRealtimeProject({ ...project, shapes: [{ ...project.shapes[0], points: [{ x: 10001, y: 0 }] }] })).toThrow("坐标");
        expect(() => readRealtimeProject({ ...project, shapes: [{ ...project.shapes[0], width: 0 }] })).toThrow();
    });

    test("画面风格作为可选系统模型提示补充，原始风格不改用户提示", () => {
        const { params } = newRealtimeProject();
        expect(realtimePrompt(params)).toBe(params.prompt);
        expect(realtimePrompt({ prompt: "  山间木屋  ", style: "cinematic" })).toBe("山间木屋\n\n风格方向：电影感影像，克制的电影布光与自然景深");
        for (const style of REALTIME_STYLES.slice(1)) expect(realtimePrompt({ prompt: "画面", style })).toContain("风格方向：");
    });

    test("只发送模型声明的种子与强度，按模型量程、步长定型", () => {
        const { params } = newRealtimeProject();
        expect(realtimeModelParameters(params, [], 42)).toEqual({ values: {}, seedSupported: false, strengthSupported: false });
        const fields: ImageParameter[] = [
            { name: "seed", label: "种子", type: "integer", min: 0, max: 100 },
            { name: "denoising_strength", label: "重绘强度", type: "number", min: 0, max: 1, step: 0.05 },
        ];
        expect(realtimeModelParameters({ ...params, strength: 53 }, fields, 42)).toEqual({ values: { seed: 42, denoising_strength: 0.55 }, seedSupported: true, strengthSupported: true });
        expect(() => realtimeModelParameters(params, fields, 101)).toThrow("种子");
        expect(
            realtimeModelParameters(
                params,
                fields.map((entry) => ({ ...entry, enabled: false })),
                42,
            ).values,
        ).toEqual({});
        expect(realtimeModelParameters({ ...params, strength: 73 }, [{ name: "strength", label: "强度", type: "integer", max: 100, step: 5 }], 42).values).toEqual({ strength: 75 });
        expect(() => realtimeModelParameters({ ...params, strength: 0 }, [{ name: "denoise", label: "强度", type: "number", min: 0.1, max: 1 }], 42)).toThrow("支持范围");
    });

    test("选取顶层图形并支持长笔触，不以展开数组导致栈溢出", () => {
        const first: RealtimeShape = {
            id: "bottom",
            type: "rect",
            points: [
                { x: 0, y: 0 },
                { x: 100, y: 100 },
            ],
            color: "#112233",
            width: 2,
        };
        const top: RealtimeShape = {
            ...first,
            id: "top",
            points: [
                { x: 20, y: 20 },
                { x: 80, y: 80 },
            ],
        };
        expect(realtimeHit([first, top], { x: 50, y: 50 })).toBe("top");
        expect(realtimeHit([first, top], { x: 5, y: 5 })).toBe("bottom");
        expect(realtimeHit([first], { x: 200, y: 200 })).toBeUndefined();
        const stroke: RealtimeShape = { ...first, type: "brush", points: Array.from({ length: 100_000 }, (_, index) => ({ x: index / 10, y: 10 })) };
        expect(realtimeHit([stroke], { x: 5000, y: 10 })).toBe("bottom");
    });
});

function clock() {
    let now = 0,
        sequence = 0;
    const pending = new Map<number, { at: number; callback: () => void }>();
    return {
        timers: {
            set(callback: () => void, delay: number) {
                const id = ++sequence;
                pending.set(id, { at: now + delay, callback });
                return id;
            },
            clear(handle: unknown) {
                pending.delete(handle as number);
            },
        },
        advance(ms: number) {
            const end = now + ms;
            for (;;) {
                const next = [...pending].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
                if (!next) break;
                now = next[1].at;
                pending.delete(next[0]);
                next[1].callback();
            }
            now = end;
        },
        get size() {
            return pending.size;
        },
    };
}
const flush = async () => {
    for (let count = 0; count < 12; count++) await Promise.resolve();
};
function deferred<T>() {
    let resolve!: (value: T) => void, reject!: (error: unknown) => void;
    const promise = new Promise<T>((ok, fail) => {
        resolve = ok;
        reject = fail;
    });
    return { promise, resolve, reject };
}

describe("实时绘制防抖与真实单并发调度", () => {
    test("抬笔 900ms 后才运行，新笔触替换等待中的任务", async () => {
        const time = clock(),
            starts: number[] = [],
            results: number[] = [],
            errors: unknown[] = [];
        const scheduler = createRealtimeScheduler(
            async (input: number) => {
                starts.push(input);
                return input * 10;
            },
            (value) => results.push(value),
            (error) => errors.push(error),
            time.timers,
        );
        expect(REALTIME_DEBOUNCE_MS).toBe(900);
        scheduler.update(1);
        time.advance(899);
        await flush();
        expect(starts).toEqual([]);
        scheduler.update(2);
        time.advance(899);
        await flush();
        expect(starts).toEqual([]);
        time.advance(1);
        await flush();
        expect(starts).toEqual([2]);
        expect(results).toEqual([20]);
        expect(errors).toEqual([]);
        expect(time.size).toBe(0);
        scheduler.dispose();
    });

    test("新笔触立即取消旧任务，下一次运行等待旧任务取消完成且只采用最新结果", async () => {
        const time = clock(),
            first = deferred<number>(),
            starts: number[] = [],
            signals: AbortSignal[] = [],
            results: number[] = [],
            errors: unknown[] = [];
        let current = 0,
            maxConcurrent = 0;
        const scheduler = createRealtimeScheduler(
            async (input: number, signal) => {
                starts.push(input);
                signals.push(signal);
                current++;
                maxConcurrent = Math.max(maxConcurrent, current);
                try {
                    return input === 1 ? await first.promise : input * 10;
                } finally {
                    current--;
                }
            },
            (result) => results.push(result),
            (error) => errors.push(error),
            time.timers,
        );
        scheduler.update(1);
        time.advance(900);
        await flush();
        expect(starts).toEqual([1]);
        scheduler.update(2);
        expect(signals[0]?.aborted).toBe(true);
        time.advance(900);
        await flush();
        expect(starts).toEqual([1]);
        scheduler.update(3);
        time.advance(900);
        first.resolve(10);
        await flush();
        expect(starts).toEqual([1, 3]);
        expect(results).toEqual([30]);
        expect(errors).toEqual([]);
        expect(maxConcurrent).toBe(1);
        scheduler.dispose();
    });

    test("手动预览立即开始，实际失败向上报告且同步抛错也释放任务", async () => {
        const time = clock(),
            results: number[] = [],
            errors: unknown[] = [];
        const scheduler = createRealtimeScheduler(
            (input: number) => {
                if (input === 1) throw new Error("上游拒绝请求");
                return Promise.resolve(input);
            },
            (result) => results.push(result),
            (error) => errors.push(error),
            time.timers,
        );
        await scheduler.start(1);
        expect((errors[0] as Error).message).toBe("上游拒绝请求");
        expect(time.size).toBe(0);
        await scheduler.start(2);
        expect(results).toEqual([2]);
        scheduler.dispose();
    });

    test("取消或卸载忽略迟到错误和结果，StrictMode 重启后仍可运行", async () => {
        const time = clock(),
            pending = deferred<number>(),
            results: number[] = [],
            errors: unknown[] = [];
        const scheduler = createRealtimeScheduler(
            (input: number) => (input === 1 ? pending.promise : Promise.resolve(input)),
            (result) => results.push(result),
            (error) => errors.push(error),
            time.timers,
        );
        const first = scheduler.start(1);
        await flush();
        scheduler.dispose();
        pending.reject(new Error("已取消请求的迟到错误"));
        await first;
        expect(results).toEqual([]);
        expect(errors).toEqual([]);
        scheduler.update(2);
        time.advance(900);
        await flush();
        expect(results).toEqual([]);
        scheduler.activate();
        await scheduler.start(3);
        expect(results).toEqual([3]);
        scheduler.update(4);
        scheduler.invalidate();
        time.advance(900);
        await flush();
        expect(results).toEqual([3]);
        scheduler.dispose();
    });
});
