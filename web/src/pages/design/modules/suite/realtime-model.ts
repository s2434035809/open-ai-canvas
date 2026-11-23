import { readSuiteMedia, type SuiteMedia } from "./suite-media-model";

export const REALTIME_DEBOUNCE_MS = 900;
export const REALTIME_RATIOS = ["1:1", "16:9", "3:4", "9:16"] as const;
export const REALTIME_STYLES = ["none", "cinematic", "illustration", "watercolor", "product-photo"] as const;
export type RealtimePoint = { x: number; y: number };
export type RealtimeShape = { id: string; type: "brush" | "eraser" | "rect" | "circle" | "line"; points: RealtimePoint[]; color: string; width: number };
export type RealtimeParams = { prompt: string; mode: "edit" | "draw"; ratio: (typeof REALTIME_RATIOS)[number]; style: (typeof REALTIME_STYLES)[number]; strength: number; seed: number; seedLocked: boolean; auto: boolean; model: string };
export type RealtimeProject = { params: RealtimeParams; background: string; shapes: RealtimeShape[]; base?: SuiteMedia; results: SuiteMedia[] };
export const newRealtimeProject = (): RealtimeProject => ({ params: { prompt: "", mode: "draw", ratio: "1:1", style: "none", strength: 50, seed: 42, seedLocked: true, auto: false, model: "" }, background: "#c8c8cc", shapes: [], results: [] });

const REALTIME_STYLE_PROMPTS: Record<Exclude<RealtimeParams["style"], "none">, string> = {
    cinematic: "电影感影像，克制的电影布光与自然景深",
    illustration: "精致插画，清晰线条与协调的色彩层次",
    watercolor: "淡彩水彩，透明叠色与细腻纸面质感",
    "product-photo": "专业产品摄影，干净背景与柔和影棚光",
};

export function realtimePrompt(params: Pick<RealtimeParams, "prompt" | "style">) {
    const prompt = params.prompt.trim();
    const style = params.style === "none" ? "" : REALTIME_STYLE_PROMPTS[params.style];
    return style ? `${prompt}\n\n风格方向：${style}` : params.prompt;
}

export function validateRealtimeParams(value: unknown): RealtimeParams {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("实时绘制参数格式错误。");
    const p = value as Record<string, unknown>;
    if (
        typeof p.prompt !== "string" ||
        p.prompt.length > 24_000 ||
        (p.mode !== "edit" && p.mode !== "draw") ||
        !REALTIME_RATIOS.includes(p.ratio as RealtimeParams["ratio"]) ||
        (p.style !== undefined && !REALTIME_STYLES.includes(p.style as RealtimeParams["style"])) ||
        typeof p.strength !== "number" ||
        !Number.isFinite(p.strength) ||
        p.strength < 0 ||
        p.strength > 100 ||
        !Number.isSafeInteger(p.seed) ||
        (p.seed as number) < 0 ||
        (p.seed as number) > 2_147_483_647 ||
        typeof p.seedLocked !== "boolean" ||
        typeof p.auto !== "boolean" ||
        typeof p.model !== "string"
    )
        throw new Error("实时绘制的种子、强度或画幅参数无效。");
    return { prompt: p.prompt, mode: p.mode, ratio: p.ratio as RealtimeParams["ratio"], style: (p.style ?? "none") as RealtimeParams["style"], strength: p.strength, seed: p.seed as number, seedLocked: p.seedLocked, auto: p.auto, model: p.model };
}

export function nextRealtimeSeed(params: Pick<RealtimeParams, "seed" | "seedLocked">, random = Math.random) {
    return params.seedLocked ? params.seed : Math.floor(Math.max(0, Math.min(1 - Number.EPSILON, random())) * 2_147_483_648);
}

export function readRealtimeProject(value: unknown): RealtimeProject {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("实时绘制工程格式错误。");
    const p = value as Record<string, unknown>;
    if (typeof p.background !== "string" || !/^#[\da-f]{6}$/i.test(p.background) || !Array.isArray(p.shapes) || p.shapes.length > 10_000 || !Array.isArray(p.results) || p.results.length > 100) throw new Error("绘图工程的画布或历史格式错误。");
    const shapes = p.shapes.map((input): RealtimeShape => {
        if (!input || typeof input !== "object") throw new Error("绘图对象无效。");
        const shape = input as Record<string, unknown>;
        if (
            typeof shape.id !== "string" ||
            !["brush", "eraser", "rect", "circle", "line"].includes(String(shape.type)) ||
            typeof shape.color !== "string" ||
            !/^#[\da-f]{6}$/i.test(shape.color) ||
            typeof shape.width !== "number" ||
            !Number.isFinite(shape.width) ||
            shape.width < 1 ||
            shape.width > 100 ||
            !Array.isArray(shape.points) ||
            !shape.points.length ||
            shape.points.length > 100_000
        )
            throw new Error("绘图对象格式错误。");
        const points = shape.points.map((point: unknown) => {
            if (!point || typeof point !== "object") throw new Error("笔触坐标无效。");
            const { x, y } = point as RealtimePoint;
            if (![x, y].every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 10_000)) throw new Error("笔触坐标无效。");
            return { x, y };
        });
        return { id: shape.id, type: shape.type as RealtimeShape["type"], color: shape.color, width: shape.width, points };
    });
    const base = p.base === undefined ? undefined : readSuiteMedia(p.base);
    const results = p.results.map(readSuiteMedia);
    if ((base?.kind !== undefined && base.kind !== "image") || results.some((item) => item.kind !== "image")) throw new Error("实时绘制工程只支持图片素材。");
    return { params: validateRealtimeParams(p.params), background: p.background, shapes, base, results };
}

export function realtimeSize(ratio: RealtimeParams["ratio"]) {
    const [w, h] = ratio.split(":").map(Number) as [number, number];
    const scale = 1024 / Math.max(w, h);
    return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

type SchedulerTimer = { set(callback: () => void, delay: number): unknown; clear(handle: unknown): void };
/** Each revision cancels its predecessor, then waits for server cancellation before acquiring the one task slot. */
export function createRealtimeScheduler<T, R>(
    runner: (input: T, signal: AbortSignal) => Promise<R>,
    onResult: (result: R) => void,
    onError: (error: unknown) => void,
    timers: SchedulerTimer = { set: (callback, delay) => setTimeout(callback, delay), clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) },
) {
    let revision = 0,
        timer: unknown,
        controller: AbortController | undefined;
    let active: Promise<unknown> = Promise.resolve();
    let disposed = false;
    const invalidate = () => {
        revision++;
        if (timer !== undefined) {
            timers.clear(timer);
            timer = undefined;
        }
        controller?.abort();
    };
    const run = async (input: T, epoch: number) => {
        await active.catch(() => undefined);
        if (disposed || epoch !== revision) return;
        const current = new AbortController();
        controller = current;
        const job = Promise.resolve().then(() => runner(input, current.signal));
        active = job;
        try {
            const result = await job;
            if (!disposed && !current.signal.aborted && epoch === revision) onResult(result);
        } catch (cause) {
            if (!disposed && !current.signal.aborted && epoch === revision) onError(cause);
        } finally {
            if (controller === current) controller = undefined;
        }
    };
    return {
        activate() {
            disposed = false;
        },
        invalidate,
        update(input: T) {
            invalidate();
            const epoch = revision;
            timer = timers.set(() => {
                timer = undefined;
                void run(input, epoch);
            }, REALTIME_DEBOUNCE_MS);
        },
        start(input: T) {
            invalidate();
            return run(input, revision);
        },
        dispose() {
            disposed = true;
            invalidate();
        },
    };
}

export const REALTIME_EXAMPLES = [
    {
        label: "山间木屋",
        prompt: "山间湖畔的一间木屋，松林与晨雾，细腻水彩风格",
        shapes: [
            {
                type: "rect",
                color: "#b88966",
                width: 8,
                points: [
                    { x: 340, y: 420 },
                    { x: 680, y: 720 },
                ],
            },
            {
                type: "line",
                color: "#415f52",
                width: 60,
                points: [
                    { x: 150, y: 700 },
                    { x: 300, y: 250 },
                    { x: 460, y: 700 },
                ],
            },
        ],
    },
    {
        label: "花瓶静物",
        prompt: "窗边的一枝花与陶瓷花瓶，自然侧光，克制的静物摄影",
        shapes: [
            {
                type: "circle",
                color: "#c8a777",
                width: 10,
                points: [
                    { x: 370, y: 450 },
                    { x: 650, y: 850 },
                ],
            },
            {
                type: "line",
                color: "#587345",
                width: 15,
                points: [
                    { x: 510, y: 500 },
                    { x: 550, y: 220 },
                ],
            },
            {
                type: "circle",
                color: "#d78286",
                width: 50,
                points: [
                    { x: 470, y: 150 },
                    { x: 620, y: 280 },
                ],
            },
        ],
    },
    {
        label: "城市建筑",
        prompt: "错落的现代城市建筑，傍晚暖光，建筑概念设计",
        shapes: [
            {
                type: "rect",
                color: "#6c8295",
                width: 60,
                points: [
                    { x: 200, y: 300 },
                    { x: 440, y: 820 },
                ],
            },
            {
                type: "rect",
                color: "#baa991",
                width: 60,
                points: [
                    { x: 520, y: 160 },
                    { x: 760, y: 820 },
                ],
            },
        ],
    },
    {
        label: "产品台座",
        prompt: "陶瓷香氛瓶立在浅色圆台上，柔和影棚光，精致产品摄影",
        shapes: [
            {
                type: "circle",
                color: "#bdb9b3",
                width: 30,
                points: [
                    { x: 200, y: 650 },
                    { x: 820, y: 850 },
                ],
            },
            {
                type: "rect",
                color: "#8f9b85",
                width: 30,
                points: [
                    { x: 400, y: 350 },
                    { x: 620, y: 700 },
                ],
            },
        ],
    },
] as const;
