export type StageVector = [number, number, number];
export type StageTransform = { position: StageVector; rotation: StageVector; scale: StageVector };
export type StageKeyframe = StageTransform & { time: number };
export const STAGE_RATIOS = { "16:9": 16 / 9, "9:16": 9 / 16, "2.39:1": 2.39, "1:1": 1 } as const;
export type StageRatio = keyof typeof STAGE_RATIOS;
export const STAGE_OBJECTS = { actor: "人物", box: "方体", cylinder: "圆柱", wall: "墙面", couch: "沙发", lamp: "落地灯", tree: "树", camera: "机位" } as const;
export type StageObjectKind = keyof typeof STAGE_OBJECTS;
export type StageObject = {
    id: string;
    name: string;
    kind: StageObjectKind;
    transform: StageTransform;
    keyframes: StageKeyframe[];
    color: string;
    visible: boolean;
    fov?: number;
};
export type FilmStageScene = { duration: number; ratio: StageRatio; activeCameraId: string; objects: StageObject[] };
export type StageOutput = { storageKey: string; name: string; kind: "image" | "video"; width: number; height: number };
export type FilmStageProject = { scene: FilmStageScene; background?: string; panorama: boolean; outputs: StageOutput[] };

const defaultScale: StageVector = [1, 1, 1];
const origin: StageVector = [0, 0, 0];
const MAX_OBJECTS = 96;
const MAX_KEYFRAMES = 60;

function record(value: unknown, keys: string[], label: string): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !keys.includes(key))) throw new Error(`${label}格式无效。`);
    return value as Record<string, unknown>;
}

function bounded(value: unknown, min: number, max: number, label: string) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new Error(`${label}须在 ${min}–${max} 之间。`);
    return value;
}

function vector(value: unknown, min: number, max: number, label: string): StageVector {
    if (!Array.isArray(value) || value.length !== 3) throw new Error(`${label}须包含 X、Y、Z 三轴。`);
    return [bounded(value[0], min, max, label), bounded(value[1], min, max, label), bounded(value[2], min, max, label)];
}

function transformFrom(value: Record<string, unknown>): StageTransform {
    return { position: vector(value.position, -100, 100, "位置"), rotation: vector(value.rotation, -360, 360, "旋转"), scale: vector(value.scale, 0.05, 30, "缩放") };
}

function nameFrom(value: unknown, label: string) {
    if (typeof value !== "string" || !value.trim() || [...value].length > 120) throw new Error(`${label}须为 1–120 字。`);
    return value;
}

function parseScene(value: unknown): FilmStageScene {
    const input = record(value, ["duration", "ratio", "activeCameraId", "objects"], "场景");
    const duration = bounded(input.duration, 1, 30, "时间轴长度");
    if (typeof input.ratio !== "string" || !Object.hasOwn(STAGE_RATIOS, input.ratio)) throw new Error("画幅比例无效。");
    if (!Array.isArray(input.objects) || input.objects.length < 1 || input.objects.length > MAX_OBJECTS) throw new Error(`场景须包含 1–${MAX_OBJECTS} 个物体。`);
    const ids = new Set<string>();
    const objects = input.objects.map((value): StageObject => {
        const object = record(value, ["id", "name", "kind", "transform", "keyframes", "color", "visible", "fov"], "物体");
        const { id, kind, color, visible } = object;
        if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || ids.has(id)) throw new Error("物体 ID 缺失或重复。");
        ids.add(id);
        if (typeof kind !== "string" || !Object.hasOwn(STAGE_OBJECTS, kind)) throw new Error("物体类型无效。");
        if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color) || typeof visible !== "boolean") throw new Error("物体颜色或可见性无效。");
        if (!Array.isArray(object.keyframes) || object.keyframes.length > MAX_KEYFRAMES) throw new Error(`每条轨道最多 ${MAX_KEYFRAMES} 个关键帧。`);
        const keyframes = object.keyframes.map((value, index): StageKeyframe => {
            const key = record(value, ["time", "position", "rotation", "scale"], "关键帧");
            const time = bounded(key.time, 0, duration, "关键帧时间");
            if (index > 0 && time <= (object.keyframes as StageKeyframe[])[index - 1]!.time) throw new Error("关键帧时间必须按升序排列且不可重复。");
            return { time, ...transformFrom(key) };
        });
        if (kind !== "camera" && Object.hasOwn(object, "fov")) throw new Error("只有机位可以设置 FOV。");
        const fov = kind === "camera" ? bounded(object.fov, 15, 100, "FOV") : undefined;
        return { id, kind: kind as StageObjectKind, name: nameFrom(object.name, "物体名称"), color, visible, transform: transformFrom(record(object.transform, ["position", "rotation", "scale"], "变换")), keyframes, ...(fov !== undefined ? { fov } : {}) };
    });
    const camera = objects.find((object) => object.kind === "camera" && object.id === input.activeCameraId);
    if (!camera) throw new Error("请指定场景中存在的机位。");
    return { duration, ratio: input.ratio as StageRatio, activeCameraId: camera.id, objects };
}

export const FilmStageSceneSchema = {
    parse: parseScene,
    safeParse(value: unknown): { success: true; data: FilmStageScene } | { success: false; error: Error } {
        try {
            return { success: true, data: parseScene(value) };
        } catch (error) {
            return { success: false, error: error instanceof Error ? error : new Error("无法读取场景。") };
        }
    },
};

export function interpolateFilmStageTransform(keyframes: readonly StageKeyframe[], time: number, fallback: StageTransform): StageTransform {
    if (!keyframes.length || (time === 0 && keyframes[0]!.time > 0)) return fallback;
    const rightIndex = keyframes.findIndex((key) => key.time >= time);
    if (rightIndex === -1) return keyframes[keyframes.length - 1]!;
    const right = keyframes[rightIndex]!;
    if (time === right.time) return right;
    const left = keyframes[rightIndex - 1] ?? { time: 0, ...fallback };
    const amount = (time - left.time) / (right.time - left.time);
    const lerp = (a: StageVector, b: StageVector) => a.map((value, index) => value + (b[index]! - value) * amount) as StageVector;
    return { position: lerp(left.position, right.position), rotation: lerp(left.rotation, right.rotation), scale: lerp(left.scale, right.scale) };
}

export function writeStageKeyframe(object: StageObject, time: number, { position, rotation, scale }: StageTransform) {
    const snapped = Math.round(time * 100) / 100;
    const keyframes = object.keyframes.filter((key) => key.time !== snapped);
    if (keyframes.length >= MAX_KEYFRAMES) throw new Error(`每条轨道最多 ${MAX_KEYFRAMES} 个关键帧。`);
    return { ...object, keyframes: [...keyframes, { time: snapped, position, rotation, scale }].sort((a, b) => a.time - b.time) };
}

function stageObject(id: string, kind: StageObjectKind, name: string, color: string, position: StageVector, scale: StageVector = defaultScale, rotation: StageVector = origin): StageObject {
    return { id, kind, name, color, transform: { position: [...position], rotation: [...rotation], scale: [...scale] }, visible: true, keyframes: [], ...(kind === "camera" ? { fov: 46 } : {}) };
}

export function newStageObject(kind: StageObjectKind, count: number) {
    return stageObject(crypto.randomUUID(), kind, `${STAGE_OBJECTS[kind]} ${count + 1}`, kind === "actor" ? "#5685aa" : "#b18b69", kind === "camera" ? [4, 2.5, 6] : [0, 0, 0], defaultScale, kind === "camera" ? [-10, 30, 0] : origin);
}

export const STAGE_PRESETS = ["室内对话", "街道场景", "产品摄影棚"] as const;

export function filmStagePreset(index = 0): FilmStageScene {
    const camera = stageObject("camera-a", "camera", "机位 1", "#a6bac9", [4.2, 2.4, 7.6], defaultScale, [-9, 28, 0]);
    const second = stageObject("camera-b", "camera", "机位 2", "#a6bac9", [-4.6, 2.2, 5.4], defaultScale, [-10, -41, 0]);
    const actor = (id: string, name: string, x: number, color: string, angle: number) => stageObject(id, "actor", name, color, [x, 0, 0.3], defaultScale, [0, angle, 0]);
    const furniture =
        index === 1
            ? [
                  stageObject("road", "box", "路面", "#52616d", [0, 0, 0], [9, 0.05, 6]),
                  ...[-3, -1, 1, 3].map((x, i) => stageObject(`line-${i}`, "box", `车道线 ${i + 1}`, "#d0c9a8", [x, 0.051, 1], [0.8, 0.05, 0.06])),
                  stageObject("bldg-a", "box", "街角建筑", "#8e9fab", [-3, 0, -3], [2.8, 3.8, 1.8]),
                  stageObject("bldg-b", "box", "相邻建筑", "#cab097", [0, 0, -3], [2.8, 2.9, 1.8]),
                  stageObject("tree", "tree", "行道树", "#739682", [2.8, 0, -2]),
                  actor("actor-a", "行人", -1, "#ba7b69", 25),
              ]
            : index === 2
              ? [
                    stageObject("wall-a", "wall", "摄影背景", "#a2aeb0", [0, 0, -2.5], [6, 3.3, 0.18]),
                    stageObject("podium", "cylinder", "摄影台", "#d3c7b6", [0, 0, 0], [1.7, 0.76, 1.7]),
                    stageObject("product", "box", "主体", "#679f95", [0, 0.76, 0], [0.72, 1.15, 0.6]),
                    stageObject("lamp-a", "lamp", "主灯", "#d9cab3", [-2.4, 0, 0.2]),
                    stageObject("lamp-b", "lamp", "辅灯", "#c9ced6", [2.2, 0, 0.9]),
                ]
              : [
                    stageObject("wall-a", "wall", "后墙", "#b9b7b0", [0, 0, -2.3], [7, 2.65, 0.12]),
                    stageObject("wall-b", "wall", "侧墙", "#c4beb1", [-3.45, 0, -0.5], [3.6, 2.65, 0.12], [0, 90, 0]),
                    stageObject("window", "box", "窗面", "#95b3c5", [-1.65, 1.18, -2.21], [1.45, 1.06, 0.05]),
                    stageObject("couch", "couch", "双人沙发", "#7d9987", [0, 0, -1.35]),
                    stageObject("table", "cylinder", "圆形茶几", "#b99777", [0, 0, 0.2], [1.02, 0.55, 1.02]),
                    stageObject("lamp", "lamp", "落地灯", "#d3c9ae", [2.45, 0, -1.35]),
                    actor("actor-a", "人物 1", -1.4, "#6489ad", 25),
                    actor("actor-b", "人物 2", 1.4, "#bd816c", -28),
                ];
    return { duration: 10, ratio: "16:9", activeCameraId: camera.id, objects: [...furniture, camera, second] };
}

const isReference = (value: unknown): value is string => typeof value === "string" && /^resource:[^\s/:?#]+$/.test(value);

export function parseFilmStageProject(value: unknown): FilmStageProject {
    const input = record(value, ["scene", "background", "panorama", "outputs"], "片场工程");
    if ((input.background !== undefined && !isReference(input.background)) || typeof input.panorama !== "boolean" || !Array.isArray(input.outputs)) throw new Error("片场工程的素材引用无效。");
    const outputs = input.outputs.map((value): StageOutput => {
        const output = record(value, ["storageKey", "name", "kind", "width", "height"], "片场产出");
        if (!isReference(output.storageKey) || (output.kind !== "image" && output.kind !== "video")) throw new Error("片场产出引用无效。");
        return { storageKey: output.storageKey, kind: output.kind, name: nameFrom(output.name, "产出名称"), width: bounded(output.width, 1, 4096, "宽"), height: bounded(output.height, 1, 4096, "高") };
    });
    return { scene: parseScene(input.scene), background: input.background, panorama: input.panorama, outputs };
}

export const createFilmStageProject = (): FilmStageProject => ({ scene: filmStagePreset(), panorama: false, outputs: [] });
export const filmStageStorageKeys = (project: FilmStageProject) => [...(project.background ? [project.background] : []), ...project.outputs.map((output) => output.storageKey)];
