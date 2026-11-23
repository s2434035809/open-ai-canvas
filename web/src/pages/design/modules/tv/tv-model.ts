import type { DramaShot } from "@/services/api/drama";

export const TV_SUB_APPS = [
    { id: "drama", label: "短剧制作" },
    { id: "video-remix", label: "视频复刻" },
    { id: "clip", label: "智能剪辑" },
    { id: "filmstage", label: "3D 片场" },
] as const;
export type TvSubApp = (typeof TV_SUB_APPS)[number]["id"];
export const TV_ROOT = "/plugins/design/tv";

export function resolveTvSubApp(slug?: string): TvSubApp {
    return TV_SUB_APPS.find((item) => item.id === slug)?.id ?? "drama";
}

export const DRAMA_STEPS = ["剧本", "资产", "分镜", "镜头", "成片"] as const;
export const REMIX_STEPS = ["参考视频", "替换内容", "确认分镜", "成片与导出"] as const;
export const TV_RATIOS = ["16:9", "9:16", "3:4", "4:3", "1:1", "2.39:1"];

export function dramaStepState(index: number, hasSource: boolean, shotCount: number, adoptedCount: number, segmentCount: number) {
    const complete = [hasSource, false, shotCount > 0, segmentCount > 0 && adoptedCount === segmentCount, false];
    return DRAMA_STEPS.map((title, step) => ({ title, active: step === index, complete: complete[step] }));
}

export function moveItem<T>(items: T[], from: number, to: number) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= items.length || to >= items.length || from === to) return items;
    const next = [...items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    return next;
}

export type SubtitleCue = { startSec: number; endSec: number; text: string };

export function parseSubtitleTimestamp(value: string, format: "srt" | "vtt"): number {
    const pattern = format === "srt" ? /^(\d{2,}):([0-5]\d):([0-5]\d),(\d{3})$/ : /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/;
    const match = pattern.exec(value);
    if (!match) throw new Error(`字幕时间戳无效：${value}`);
    const ms = Number(match[1] || 0) * 3_600_000 + Number(match[2]) * 60_000 + Number(match[3]) * 1000 + Number(match[4]);
    if (!Number.isSafeInteger(ms)) throw new Error(`字幕时间戳超出范围：${value}`);
    return ms / 1000;
}

export function parseSubtitles(input: string, format: "srt" | "vtt"): SubtitleCue[] {
    const source = input
        .replace(/^\uFEFF/, "")
        .replace(/\r\n?/g, "\n")
        .trim();
    const blocks = source.split(/\n[\t ]*\n+/);
    if (format === "vtt" && !/^WEBVTT(?:[\t ][^\n]*)?$/.test(blocks.shift()?.split("\n")[0] || "")) throw new Error("WebVTT 文件缺少 WEBVTT 文件头。");
    const cues: SubtitleCue[] = [];
    for (const block of blocks) {
        if (!block.trim() || (format === "vtt" && /^(?:NOTE(?:[\t \n]|$)|STYLE(?:\n|$)|REGION(?:\n|$))/.test(block))) continue;
        const lines = block.split("\n");
        if (!lines[0].includes("-->") && (format === "vtt" || /^\d+$/.test(lines[0].trim()))) lines.shift();
        const timing = /^([^\s]+)[\t ]+-->[\t ]+([^\s]+)([\t ].*)?$/.exec(lines.shift()?.trim() ?? "");
        if (!timing || (format === "srt" && timing[3])) throw new Error(`第 ${cues.length + 1} 条字幕缺少有效时间区间。`);
        const startSec = parseSubtitleTimestamp(timing[1], format);
        const endSec = parseSubtitleTimestamp(timing[2], format);
        const text = lines.join("\n").trim();
        if (endSec <= startSec || !text) throw new Error(`第 ${cues.length + 1} 条字幕必须有文本，结束时间必须晚于开始时间。`);
        cues.push({ startSec, endSec, text });
    }
    if (!cues.length) throw new Error("字幕文件没有可读取的字幕。");
    return cues.sort((a, b) => a.startSec - b.startSec);
}

export function formatTvTime(seconds: number, milliseconds = false) {
    const ms = Math.max(0, Math.round(seconds * 1000));
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor(ms / 60_000) % 60;
    const s = Math.floor(ms / 1000) % 60;
    const pad = (value: number) => String(value).padStart(2, "0");
    if (milliseconds) return `${pad(h)}:${pad(m)}:${pad(s)},${String(ms % 1000).padStart(3, "0")}`;
    return `${h > 0 ? `${pad(h)}:` : ""}${pad(m)}:${pad(s)}`;
}

export function subtitleSrt(cues: SubtitleCue[], startSec = 0, endSec = Number.POSITIVE_INFINITY) {
    return cues
        .filter((cue) => cue.startSec < endSec && cue.endSec > startSec)
        .map((cue, index) => `${index + 1}\n${formatTvTime(Math.max(cue.startSec, startSec) - startSec, true)} --> ${formatTvTime(Math.min(cue.endSec, endSec) - startSec, true)}\n${cue.text}\n`)
        .join("\n");
}

export function sampleVideoTimes(durationSec: number, count: number): number[] {
    if (!Number.isFinite(durationSec) || durationSec <= 0 || !Number.isInteger(count) || count < 1 || count > 24) throw new Error("抽帧需要有效的视频时长和帧数。");
    // 每个时间片取中点，避免恰好落在视频末端。
    return Array.from({ length: count }, (_, i) => (durationSec * (i + 0.5)) / count);
}

export type TvMediaKind = "image" | "video" | "audio";
export type TvMedia = { storageKey: string; name: string; kind: TvMediaKind };
export type ClipHighlight = { title: string; startSec: number; endSec: number; reason: string; socialCopy: string };
export type ClipRange = ClipHighlight & { id: string; selected: boolean };
export type RemixShot = {
    startSec: number;
    endSec: number;
    shotSize: string;
    camera: string;
    action: string;
    dialogue: string;
    prompt: string;
    image?: TvMedia;
    video?: TvMedia;
};

export type ClipProject = { source?: TvMedia; cues: SubtitleCue[]; highlights: ClipRange[]; goal: string; language: string; seconds: number; count: number };
export type RemixProject = { source?: TvMedia; frames: Array<TvMedia & { at: number }>; shots: RemixShot[]; replacements: TvMedia[]; style: string; rewrite: string };

export const emptyClipProject = (): ClipProject => ({ cues: [], highlights: [], goal: "", language: "中文", seconds: 30, count: 3 });
export const emptyRemixProject = (): RemixProject => ({ frames: [], shots: [], replacements: [], style: "", rewrite: "" });

function record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("应返回 JSON 对象。");
    return value as Record<string, unknown>;
}

function textField(item: Record<string, unknown>, field: string, allowEmpty = false): string {
    const value = item[field];
    if (typeof value !== "string" || (!allowEmpty && !value.trim())) throw new Error(`字段 ${field} 必须为${allowEmpty ? "" : "非空"}文本。`);
    return value.trim();
}

function exactFields(item: Record<string, unknown>, fields: string[]) {
    if (Object.keys(item).length !== fields.length || fields.some((field) => !Object.hasOwn(item, field))) throw new Error(`需要字段 ${fields.join("、")}。`);
}

function timeRange(item: Record<string, unknown>, durationSec: number) {
    const { startSec, endSec } = item;
    if (typeof startSec !== "number" || typeof endSec !== "number" || !Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec || endSec > durationSec) {
        throw new Error("片段起止时间超出视频范围，或结束时间未晚于开始时间。");
    }
    return { startSec, endSec };
}

export function parseTvAgentJson(content: string): unknown {
    const body = /^(?:```(?:json)?\s*\n)([\s\S]*?)\n```$/i.exec(content.trim())?.[1] ?? content.trim();
    try {
        return JSON.parse(body);
    } catch {
        throw new Error("小影返回的内容无法解析为 JSON，请重新生成。");
    }
}

function resultList(value: unknown, max: number, label: string): unknown[] {
    if (!Array.isArray(value) || !value.length || value.length > max) throw new Error(`${label}需要 1–${max} 条记录。`);
    return value;
}

export function parseHighlights(value: unknown, durationSec: number, limit = 10): ClipHighlight[] {
    return resultList(value, limit, "精彩片段").map((entry) => {
        const item = record(entry);
        exactFields(item, ["title", "startSec", "endSec", "reason", "socialCopy"]);
        return { ...timeRange(item, durationSec), title: textField(item, "title"), reason: textField(item, "reason"), socialCopy: textField(item, "socialCopy") };
    });
}

export function parseRemixShots(value: unknown, durationSec: number): RemixShot[] {
    let previousEnd = 0;
    return resultList(value, 128, "复刻分镜").map((entry) => {
        const item = record(entry);
        exactFields(item, ["startSec", "endSec", "shotSize", "camera", "action", "dialogue", "prompt"]);
        const interval = timeRange(item, durationSec);
        if (interval.startSec < previousEnd) throw new Error("复刻镜头必须按时间正序排列且不能重叠。");
        previousEnd = interval.endSec;
        return { ...interval, shotSize: textField(item, "shotSize"), camera: textField(item, "camera"), action: textField(item, "action"), dialogue: textField(item, "dialogue", true), prompt: textField(item, "prompt") };
    });
}

export function tvMedia(value: unknown, kind?: TvMediaKind): TvMedia {
    const item = record(value);
    const { storageKey } = item;
    if (typeof storageKey !== "string" || !/^resource:[^\s/:?#]+$/.test(storageKey)) throw new Error("影视工程只保存已上传的素材引用。");
    if (item.kind !== "image" && item.kind !== "video" && item.kind !== "audio") throw new Error("素材类型无效。");
    if (kind && item.kind !== kind) throw new Error(`所选素材类型必须为 ${kind}。`);
    return { storageKey, name: textField(item, "name"), kind: item.kind };
}

export function validateRemixProject(value: unknown): RemixProject {
    const input = record(value);
    if (!Array.isArray(input.frames) || !Array.isArray(input.shots) || !Array.isArray(input.replacements)) throw new Error("复刻工程缺少抽帧、分镜或替换素材。");
    const frames = input.frames.map((value) => {
        const item = record(value);
        if (typeof item.at !== "number" || !Number.isFinite(item.at) || item.at < 0) throw new Error("抽帧时间无效。");
        return { ...tvMedia(item, "image"), at: item.at };
    });
    const shots = input.shots.length
        ? parseRemixShots(
              input.shots.map((value) => {
                  const { image: _image, video: _video, ...row } = record(value);
                  return row;
              }),
              Number.POSITIVE_INFINITY,
          ).map((shot, index) => {
              const item = record((input.shots as unknown[])[index]);
              return { ...shot, ...(item.image ? { image: tvMedia(item.image, "image") } : {}), ...(item.video ? { video: tvMedia(item.video, "video") } : {}) };
          })
        : [];
    return { source: input.source ? tvMedia(input.source, "video") : undefined, frames, shots, replacements: input.replacements.map((value) => tvMedia(value, "image")), style: textField(input, "style", true), rewrite: textField(input, "rewrite", true) };
}

export function validateClipProject(value: unknown): ClipProject {
    const item = record(value);
    const { seconds, count } = item;
    if (!Array.isArray(item.cues) || !Array.isArray(item.highlights) || typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 1 || typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 10)
        throw new Error("剪辑工程参数无效。");
    const cues = item.cues.map((value) => {
        const cue = record(value);
        return { ...timeRange(cue, Number.POSITIVE_INFINITY), text: textField(cue, "text") };
    });
    const highlights = item.highlights.map((value) => {
        const entry = record(value);
        if (typeof entry.selected !== "boolean") throw new Error("片段选择状态无效。");
        return { ...timeRange(entry, Number.POSITIVE_INFINITY), title: textField(entry, "title", true), reason: textField(entry, "reason", true), socialCopy: textField(entry, "socialCopy", true), id: textField(entry, "id"), selected: entry.selected };
    });
    return { source: item.source ? tvMedia(item.source, "video") : undefined, cues, highlights, seconds, count, goal: textField(item, "goal", true), language: textField(item, "language") };
}

export type DramaStoryboardShot = Pick<DramaShot, "scene" | "speaker" | "dialogue" | "action" | "shotSize" | "camera" | "imagePrompt" | "videoPrompt"> & {
    id?: string;
    durationSeconds: number;
    sceneCastId?: string;
    castIds?: string[];
    lookCastIds?: string[];
    propIds?: string[];
    sourceQuote?: string;
    segmentTitle?: string;
};

export function blankDramaShot(scene = "新场景"): DramaStoryboardShot {
    return { scene, speaker: "", dialogue: "", action: "", shotSize: "中景", camera: "固定", imagePrompt: "", videoPrompt: "", durationSeconds: 4 };
}

export function storyboardFromShots(shots: DramaShot[]): DramaStoryboardShot[] {
    const ids = (source: string) => {
        const value: unknown = JSON.parse(source || "[]");
        if (!Array.isArray(value) || value.some((id) => typeof id !== "string")) throw new Error("短剧资产引用格式无效，请重新读取项目。");
        return value as string[];
    };
    return shots.map((shot) => ({
        id: shot.id,
        scene: shot.scene,
        speaker: shot.speaker,
        dialogue: shot.dialogue,
        action: shot.action,
        shotSize: shot.shotSize,
        camera: shot.camera,
        imagePrompt: shot.imagePrompt,
        videoPrompt: shot.videoPrompt,
        durationSeconds: shot.durationMs / 1000,
        sceneCastId: shot.sceneCastId,
        castIds: ids(shot.castIdsJson),
        lookCastIds: ids(shot.lookCastIdsJson),
        propIds: ids(shot.propIdsJson),
        sourceQuote: shot.sourceQuote,
        segmentTitle: shot.segmentTitle,
    }));
}

/** Cross-segment moves carry the entire segment so its adopted take stays attached. */
export function moveDramaStoryboard(shots: DramaStoryboardShot[], serverShots: Pick<DramaShot, "id" | "segmentIndex">[], index: number, direction: -1 | 1): DramaStoryboardShot[] {
    const target = index + direction;
    if (index < 0 || target < 0 || index >= shots.length || target >= shots.length) return shots;
    const groups = shots.map((shot, at) => (shot.id ? `segment:${serverShots.find((row) => row.id === shot.id)?.segmentIndex ?? shot.id}` : `new:${at}`));
    if (groups[index] === groups[target]) return moveItem(shots, index, target);
    const own = groups[index],
        other = groups[target];
    const ownStart = groups.indexOf(own),
        ownEnd = groups.lastIndexOf(own) + 1;
    const otherStart = groups.indexOf(other),
        otherEnd = groups.lastIndexOf(other) + 1;
    const start = Math.min(ownStart, otherStart),
        end = Math.max(ownEnd, otherEnd);
    const earlier = direction === -1 ? shots.slice(ownStart, ownEnd) : shots.slice(otherStart, otherEnd);
    const later = direction === -1 ? shots.slice(otherStart, otherEnd) : shots.slice(ownStart, ownEnd);
    return [...shots.slice(0, start), ...earlier, ...later, ...shots.slice(end)];
}

export function paragraphDramaShots(source: string): DramaStoryboardShot[] {
    const paragraphs = source
        .trim()
        .split(/\r?\n[\t ]*\r?\n+/)
        .filter((line) => line.trim());
    return paragraphs.map((paragraph, i) => {
        const action = paragraph.trim();
        const line = /^([^\n：:]{1,24})[：:][\t ]*(.+)$/s.exec(action);
        return { ...blankDramaShot(`场景 ${i + 1}`), action, imagePrompt: action, videoPrompt: action, ...(line ? { speaker: line[1].trim(), dialogue: line[2].trim() } : {}) };
    });
}

export type DramaProposal = { episodes: Array<{ title: string; script: string; shots: DramaStoryboardShot[] }>; assets: Array<{ kind: "character" | "scene" | "prop"; name: string; description: string }> };

export function parseDramaProposal(value: unknown): DramaProposal {
    const proposal = record(value);
    exactFields(proposal, ["episodes", "assets"]);
    const episodes = resultList(proposal.episodes, 24, "剧集提案").map((value) => {
        const episode = record(value);
        exactFields(episode, ["title", "script", "shots"]);
        const script = textField(episode, "script");
        if (Array.from(script).length > 12_000) throw new Error("单集提案正文超过 1.2 万字。");
        const shots = resultList(episode.shots, 128, "提案分镜").map((value) => {
            const shot = record(value);
            exactFields(shot, ["scene", "speaker", "dialogue", "action", "shotSize", "camera", "imagePrompt", "videoPrompt", "durationSeconds"]);
            const { durationSeconds } = shot;
            if (typeof durationSeconds !== "number" || !Number.isFinite(durationSeconds) || durationSeconds < 1 || durationSeconds > 30) throw new Error("分镜时长必须在 1–30 秒之间。");
            return {
                scene: textField(shot, "scene"),
                speaker: textField(shot, "speaker", true),
                dialogue: textField(shot, "dialogue", true),
                action: textField(shot, "action"),
                shotSize: textField(shot, "shotSize"),
                camera: textField(shot, "camera"),
                imagePrompt: textField(shot, "imagePrompt"),
                videoPrompt: textField(shot, "videoPrompt"),
                durationSeconds,
            };
        });
        return { title: textField(episode, "title"), script, shots };
    });
    if (!Array.isArray(proposal.assets) || proposal.assets.length > 100) throw new Error("资产提案格式无效。");
    const assets: DramaProposal["assets"] = proposal.assets.map((value) => {
        const asset = record(value);
        exactFields(asset, ["kind", "name", "description"]);
        const { kind } = asset;
        if (kind !== "character" && kind !== "scene" && kind !== "prop") throw new Error("提案资产类型无效。");
        return { kind, name: textField(asset, "name"), description: textField(asset, "description") };
    });
    return { episodes, assets };
}
