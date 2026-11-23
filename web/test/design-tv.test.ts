import { describe, expect, test } from "bun:test";
import type { DramaShot } from "../src/services/api/drama";
import {
    TV_ROOT,
    TV_SUB_APPS,
    DRAMA_STEPS,
    REMIX_STEPS,
    resolveTvSubApp,
    dramaStepState,
    moveItem,
    moveDramaStoryboard,
    blankDramaShot,
    paragraphDramaShots,
    storyboardFromShots,
    parseSubtitleTimestamp,
    parseSubtitles,
    subtitleSrt,
    formatTvTime,
    sampleVideoTimes,
    parseTvAgentJson,
    parseHighlights,
    parseRemixShots,
    parseDramaProposal,
    tvMedia,
    emptyClipProject,
    emptyRemixProject,
    validateClipProject,
    validateRemixProject,
    type DramaStoryboardShot,
    type TvMedia,
} from "../src/pages/design/modules/tv/tv-model";
import {
    FilmStageSceneSchema,
    STAGE_PRESETS,
    STAGE_RATIOS,
    filmStagePreset,
    newStageObject,
    createFilmStageProject,
    parseFilmStageProject,
    filmStageStorageKeys,
    interpolateFilmStageTransform,
    writeStageKeyframe,
    type StageTransform,
} from "../src/pages/design/modules/tv/filmstage/filmstage-scene";

const image: TvMedia = { kind: "image", storageKey: "resource:reference-image", name: "参考图.png" };
const video: TvMedia = { kind: "video", storageKey: "resource:reference-video", name: "参考片.mp4" };
const highlight = { title: "反转", startSec: 1, endSec: 5, reason: "情绪转折", socialCopy: "结局出乎意料" };
const remixShot = { startSec: 0, endSec: 4, shotSize: "中景", camera: "推镜", action: "人物走近", dialogue: "", prompt: "自然光下的人物" };
const transform: StageTransform = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
const endTransform: StageTransform = { position: [10, 4, -2], rotation: [0, 90, 20], scale: [3, 2, 1] };
const proposalShot = { ...blankDramaShot("街角"), action: "人物出现", imagePrompt: "雨夜街角", videoPrompt: "人物从街角走出" };
const proposal = () => ({ episodes: [{ title: "第 1 集", script: "人物：你终于来了。", shots: [{ ...proposalShot }] }], assets: [{ kind: "character", name: "甲", description: "穿风衣的人物" }] });

describe("短剧影视路由与五步制作状态", () => {
    test("四个子应用使用正式路径，默认和未知 slug 回到短剧制作", () => {
        expect(TV_ROOT).toBe("/plugins/design/tv");
        expect(TV_SUB_APPS.map((item) => item.id)).toEqual(["drama", "video-remix", "clip", "filmstage"]);
        for (const { id } of TV_SUB_APPS) expect(resolveTvSubApp(id)).toBe(id);
        expect(resolveTvSubApp()).toBe("drama");
        expect(resolveTvSubApp("missing")).toBe("drama");
        expect(REMIX_STEPS).toEqual(["参考视频", "替换内容", "确认分镜", "成片与导出"]);
    });

    test("五步状态不会将尚无分镜或部分采用的镜头标成制作完成", () => {
        expect(DRAMA_STEPS).toEqual(["剧本", "资产", "分镜", "镜头", "成片"]);
        const empty = dramaStepState(0, false, 0, 0, 0);
        expect(empty.every((item) => !item.complete)).toBe(true);
        expect(empty.filter((item) => item.active).map((item) => item.title)).toEqual(["剧本"]);
        const partial = dramaStepState(3, true, 3, 1, 2);
        expect(partial[0].complete).toBe(true);
        expect(partial[2].complete).toBe(true);
        expect(partial[3].complete).toBe(false);
        expect(dramaStepState(4, true, 3, 2, 2)[3].complete).toBe(true);
        expect(dramaStepState(4, true, 3, 2, 2)[4].complete).toBe(false);
    });

    test("按段落拆镜保留完整正文，识别中英文冒号对白，不凭空生成素材", () => {
        const shots = paragraphDramaShots(" \n张三：你来了。\r\n\r\n雨点落在窗上。\n\n李四: 我等很久了。 ");
        expect(shots).toHaveLength(3);
        expect(shots[0]).toMatchObject({ scene: "场景 1", speaker: "张三", dialogue: "你来了。", action: "张三：你来了。", durationSeconds: 4 });
        expect(shots[1].speaker).toBe("");
        expect(shots[2].dialogue).toBe("我等很久了。");
        expect(shots.every((shot) => !shot.id && shot.imagePrompt === shot.action && shot.videoPrompt === shot.action)).toBe(true);
        expect(paragraphDramaShots("\n \n")).toEqual([]);
    });

    test("服务端镜头转编辑稿保留 ID、场景、角色、造型、道具和原文关联", () => {
        const shot: DramaShot = {
            id: "shot-a",
            projectId: "project-a",
            episodeId: "episode-a",
            position: 0,
            segmentIndex: 1,
            segmentTitle: "相遇",
            scene: "街角",
            sceneCastId: "scene-a",
            castIdsJson: '["cast-a"]',
            lookCastIdsJson: '["look-a"]',
            propIdsJson: '["prop-a"]',
            speaker: "甲",
            dialogue: "你好",
            action: "甲抬头",
            shotSize: "中景",
            camera: "固定",
            transition: "cut",
            durationMs: 4500,
            imagePrompt: "雨夜街角",
            videoPrompt: "缓慢抬头",
            sourceQuote: "甲抬头说你好",
        };
        expect(storyboardFromShots([shot])[0]).toEqual({
            id: "shot-a",
            scene: "街角",
            sceneCastId: "scene-a",
            castIds: ["cast-a"],
            lookCastIds: ["look-a"],
            propIds: ["prop-a"],
            speaker: "甲",
            dialogue: "你好",
            action: "甲抬头",
            shotSize: "中景",
            camera: "固定",
            durationSeconds: 4.5,
            imagePrompt: "雨夜街角",
            videoPrompt: "缓慢抬头",
            sourceQuote: "甲抬头说你好",
            segmentTitle: "相遇",
        });
        expect(() => storyboardFromShots([{ ...shot, castIdsJson: '{"id":"cast-a"}' }])).toThrow("资产引用");
        expect(() => storyboardFromShots([{ ...shot, lookCastIdsJson: "[1]" }])).toThrow("资产引用");
    });

    test("段内调序只移动一镜，跨段调序携带整段以保持采用媒体关联", () => {
        const shots: DramaStoryboardShot[] = ["a", "b", "c", "d"].map((id) => ({ ...blankDramaShot(), id }));
        const server = [
            { id: "a", segmentIndex: 0 },
            { id: "b", segmentIndex: 0 },
            { id: "c", segmentIndex: 1 },
            { id: "d", segmentIndex: 1 },
        ];
        expect(moveDramaStoryboard(shots, server, 0, 1).map((shot) => shot.id)).toEqual(["b", "a", "c", "d"]);
        expect(moveDramaStoryboard(shots, server, 1, 1).map((shot) => shot.id)).toEqual(["c", "d", "a", "b"]);
        expect(moveDramaStoryboard(shots, server, 2, -1).map((shot) => shot.id)).toEqual(["c", "d", "a", "b"]);
        expect(shots.map((shot) => shot.id)).toEqual(["a", "b", "c", "d"]);
        expect(moveDramaStoryboard(shots, server, 0, -1)).toBe(shots);
    });

    test("新镜头可独立移动，通用调序越界不修改原列表", () => {
        const shots = [blankDramaShot("甲"), blankDramaShot("乙")];
        expect(moveDramaStoryboard(shots, [], 0, 1).map((shot) => shot.scene)).toEqual(["乙", "甲"]);
        const original = [1, 2, 3];
        expect(moveItem(original, 0, 2)).toEqual([2, 3, 1]);
        expect(moveItem(original, -1, 0)).toBe(original);
        expect(moveItem(original, 0.5, 2)).toBe(original);
        expect(moveItem(original, 1, 1)).toBe(original);
    });
});

describe("SRT / WebVTT 严格时间轴解析", () => {
    test("SRT 毫秒、跨小时及 VTT 短时间戳按整数毫秒精确解析", () => {
        expect(parseSubtitleTimestamp("01:02:03,045", "srt")).toBe(3723.045);
        expect(parseSubtitleTimestamp("00:59.999", "vtt")).toBe(59.999);
        expect(parseSubtitleTimestamp("10:59:59.999", "vtt")).toBe(39599.999);
    });

    test.each(["00:60:00,000", "00:00:60,000", "0:00:00,000", "00:00:00.000", "00:00:01,10", "-01:00:00,000", " 00:00:01,000", "999999999999999:00:00,000"])("SRT 拒绝不合规时间戳 %s", (value) => {
        expect(() => parseSubtitleTimestamp(value, "srt")).toThrow("时间戳");
    });

    test.each(["1:00.000", "60:01.000", "00:60.000", "00:01,000", "00:01.1", "1:00:01.000"])("WebVTT 拒绝不合规时间戳 %s", (value) => {
        expect(() => parseSubtitleTimestamp(value, "vtt")).toThrow("时间戳");
    });

    test("BOM / CRLF、跨行字幕和非顺序输入得到正确时间轴", () => {
        const cues = parseSubtitles("\uFEFF2\r\n00:00:03,000 --> 00:00:05,500\r\n第二句\r\n续行\r\n\r\n1\r\n00:00:00,120 --> 00:00:01,001\r\n第一句\r\n", "srt");
        expect(cues).toEqual([
            { startSec: 0.12, endSec: 1.001, text: "第一句" },
            { startSec: 3, endSec: 5.5, text: "第二句\n续行" },
        ]);
    });

    test("WebVTT 解析 ID / settings 并跳过 NOTE / STYLE / REGION 块", () => {
        const cues = parseSubtitles(
            "WEBVTT 示例\n\nNOTE\n本段为评论\n\nSTYLE\n::cue { color: white; }\n\nREGION\nid:main\n\ncue-one\n00:01.200 --> 00:03.450 position:20% align:start\n你好\n\nNOTE this is another comment\n略\n\n00:00:04.000 --> 00:00:05.000\n再见",
            "vtt",
        );
        expect(cues).toEqual([
            { startSec: 1.2, endSec: 3.45, text: "你好" },
            { startSec: 4, endSec: 5, text: "再见" },
        ]);
    });

    test.each(["", "1\n00:00:01,000 --> 00:00:01,000\n相等", "1\n00:00:02,000 --> 00:00:01,000\n倒序", "1\n00:00:00,000 --> 00:00:01,000\n", "1\n00:00:00,000 --> 00:00:01,000 align:start\n文本", "不含时间区间的文件"])(
        "SRT 拒绝无效片段或无文本：%s",
        (value) => {
            expect(() => parseSubtitles(value, "srt")).toThrow();
        },
    );

    test("WebVTT 必须声明文件头，只有注释不能伪装字幕", () => {
        expect(() => parseSubtitles("00:01.000 --> 00:02.000\n文本", "vtt")).toThrow("文件头");
        expect(() => parseSubtitles("WEBVTT\n\nNOTE\n无字幕", "vtt")).toThrow("没有可读取");
    });

    test("导出分段字幕裁剪交叠区间并将时间归零，保留换行", () => {
        const srt = subtitleSrt(
            [
                { startSec: 0, endSec: 3, text: "开头" },
                { startSec: 3, endSec: 6, text: "两行\n对白" },
                { startSec: 6, endSec: 8, text: "结尾" },
            ],
            2,
            6,
        );
        expect(parseSubtitles(srt, "srt")).toEqual([
            { startSec: 0, endSec: 1, text: "开头" },
            { startSec: 1, endSec: 4, text: "两行\n对白" },
        ]);
        expect(subtitleSrt([{ startSec: 1, endSec: 2, text: "无交叠" }], 2, 3)).toBe("");
        expect(formatTvTime(59.9996, true)).toBe("00:01:00,000");
        expect(formatTvTime(3661)).toBe("01:01:01");
    });
});

describe("抽帧与 Agent 结构化结果", () => {
    test("抽帧取等分区间中点，首尾不会读到视频结束边界", () => {
        expect(sampleVideoTimes(12, 3)).toEqual([2, 6, 10]);
        expect(sampleVideoTimes(1, 1)).toEqual([0.5]);
        const times = sampleVideoTimes(0.24, 24);
        expect(times[0]).toBeCloseTo(0.005);
        expect(times[23]).toBeCloseTo(0.235);
        expect(times.every((time, index) => time > 0 && time < 0.24 && (index === 0 || time > times[index - 1]))).toBe(true);
    });

    test.each([
        [0, 3],
        [-1, 3],
        [Number.NaN, 3],
        [Number.POSITIVE_INFINITY, 3],
        [12, 0],
        [12, 25],
        [12, 1.5],
    ])("无效抽帧 duration=%s count=%s 明确失败", (duration, count) => {
        expect(() => sampleVideoTimes(duration, count)).toThrow("抽帧");
    });

    test("Agent JSON 允许完整 json fence，拒绝说明文字和截断 JSON", () => {
        expect(parseTvAgentJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
        expect(parseTvAgentJson(" [1, 2] ")).toEqual([1, 2]);
        expect(() => parseTvAgentJson('答案如下：{"a":1}')).toThrow("无法解析");
        expect(() => parseTvAgentJson('{"a":')).toThrow("无法解析");
    });

    test("高光结果必须字段完整、数量受限、时间有界", () => {
        expect(parseHighlights([highlight], 10, 1)).toEqual([highlight]);
        for (const item of [
            { ...highlight, startSec: -1 },
            { ...highlight, endSec: 11 },
            { ...highlight, endSec: 1 },
            { ...highlight, reason: "" },
            { ...highlight, more: "extra" },
        ])
            expect(() => parseHighlights([item], 10)).toThrow();
        expect(() => parseHighlights([], 10)).toThrow();
        expect(() => parseHighlights([highlight, highlight], 10, 1)).toThrow();
    });

    test("复刻镜头按时间排序，不接受重叠、未知字段和缺少动作", () => {
        expect(parseRemixShots([remixShot, { ...remixShot, startSec: 4, endSec: 8 }], 8)).toHaveLength(2);
        expect(() => parseRemixShots([remixShot, { ...remixShot, startSec: 3, endSec: 6 }], 8)).toThrow("重叠");
        expect(() => parseRemixShots([{ ...remixShot, endSec: 9 }], 8)).toThrow("范围");
        expect(() => parseRemixShots([{ ...remixShot, action: "" }], 8)).toThrow("action");
        expect(() => parseRemixShots([{ ...remixShot, confidence: 0.9 }], 8)).toThrow("字段");
    });

    test("剧本提案严格解析且不接受模型伪造服务端镜头 ID", () => {
        const result = parseDramaProposal(proposal());
        expect(result.episodes[0].shots[0]).toEqual(proposalShot);
        expect(result.assets[0].kind).toBe("character");
        expect(() => parseDramaProposal({ ...proposal(), cost: 1 })).toThrow("字段");
        const invalid = proposal();
        invalid.episodes[0].shots[0].durationSeconds = 31;
        expect(() => parseDramaProposal(invalid)).toThrow("时长");
        const excess = proposal();
        excess.episodes[0].script = "字".repeat(12001);
        expect(() => parseDramaProposal(excess)).toThrow("1.2 万");
        expect(() => parseDramaProposal({ ...proposal(), episodes: [{ ...proposal().episodes[0], shots: [{ ...proposalShot, id: "forged-server-id" }] }] })).toThrow("字段");
    });
});

describe("影视工程仅存资源引用与参数", () => {
    test("空工程独立创建且可解析，真实引用与生成镜头可往返", () => {
        expect(validateClipProject(emptyClipProject())).toEqual(emptyClipProject());
        expect(validateRemixProject(emptyRemixProject())).toEqual(emptyRemixProject());
        const clip = { ...emptyClipProject(), source: video, cues: [{ startSec: 1, endSec: 5, text: "你好" }], highlights: [{ ...highlight, id: "clip-a", selected: true }] };
        expect(validateClipProject(JSON.parse(JSON.stringify(clip)))).toEqual(clip);
        const remix = { ...emptyRemixProject(), source: video, frames: [{ ...image, at: 1 }], replacements: [image], shots: [{ ...remixShot, image, video }] };
        expect(validateRemixProject(JSON.parse(JSON.stringify(remix)))).toEqual(remix);
    });

    test.each(["data:image/png;base64,abc", "blob:temporary", "https://external.example/file.png", "resource:abc?token=bad", "resource:a/b", "resource:abc#fragment", "resource:has space"])("拒绝工程内临时或外部素材 %s", (storageKey) => {
        expect(() => tvMedia({ ...image, storageKey })).toThrow("素材引用");
        expect(() => validateRemixProject({ ...emptyRemixProject(), replacements: [{ ...image, storageKey }] })).toThrow();
    });

    test("工程校验拒绝错误媒体类型、非法时间和参数", () => {
        expect(() => tvMedia(image, "video")).toThrow("video");
        expect(() => validateClipProject({ ...emptyClipProject(), count: 11 })).toThrow("参数");
        expect(() => validateClipProject({ ...emptyClipProject(), seconds: Number.NaN })).toThrow("参数");
        expect(() => validateClipProject({ ...emptyClipProject(), highlights: [{ ...highlight, id: "a", selected: "yes" }] })).toThrow("选择状态");
        expect(() => validateClipProject({ ...emptyClipProject(), cues: [{ startSec: 2, endSec: 1, text: "倒序" }] })).toThrow();
        expect(() => validateRemixProject({ ...emptyRemixProject(), frames: [{ ...image, at: -1 }] })).toThrow("抽帧时间");
        expect(() => validateRemixProject({ ...emptyRemixProject(), source: image })).toThrow("video");
        expect(() => validateRemixProject({ ...emptyRemixProject(), shots: [{ ...remixShot, video: image }] })).toThrow("video");
    });
});

describe("FilmStageSceneSchema 与关键帧", () => {
    test("三个真实内置场景均可编辑并包含两个可取景机位", () => {
        expect(STAGE_PRESETS).toEqual(["室内对话", "街道场景", "产品摄影棚"]);
        expect(Object.keys(STAGE_RATIOS)).toEqual(["16:9", "9:16", "2.39:1", "1:1"]);
        for (const index of [0, 1, 2]) {
            const scene = FilmStageSceneSchema.parse(filmStagePreset(index));
            expect(scene.objects.filter((object) => object.kind === "camera")).toHaveLength(2);
            expect(scene.objects.some((object) => object.kind !== "camera")).toBe(true);
            expect(scene.objects.some((object) => object.id === scene.activeCameraId && object.kind === "camera")).toBe(true);
        }
        const one = filmStagePreset(),
            two = filmStagePreset();
        one.objects[0].name = "已修改";
        expect(two.objects[0].name).not.toBe("已修改");
        one.objects.find((object) => object.kind === "actor")!.transform.scale[1] = 0.1;
        expect(two.objects.find((object) => object.kind === "actor")!.transform.scale).toEqual([1, 1, 1]);
        const firstObject = newStageObject("actor", 0),
            secondObject = newStageObject("actor", 1);
        firstObject.transform.rotation[1] = 45;
        firstObject.transform.scale[0] = 2;
        expect(secondObject.transform.rotation).toEqual([0, 0, 0]);
        expect(secondObject.transform.scale).toEqual([1, 1, 1]);
    });

    test("未知字段、非有限数值、越界位置和错误画幅明确失败", () => {
        expect(() => FilmStageSceneSchema.parse({ ...filmStagePreset(), script: "未约定执行内容" })).toThrow("场景");
        expect(() => FilmStageSceneSchema.parse({ ...filmStagePreset(), duration: 31 })).toThrow("时间轴");
        expect(() => FilmStageSceneSchema.parse({ ...filmStagePreset(), duration: Number.NaN })).toThrow();
        expect(() => FilmStageSceneSchema.parse({ ...filmStagePreset(), ratio: "invalid" })).toThrow("画幅");
        const scene = filmStagePreset();
        scene.objects[0].transform.position[0] = 101;
        expect(FilmStageSceneSchema.safeParse(scene).success).toBe(false);
        scene.objects[0].transform.position[0] = 0;
        scene.objects[0].transform.scale[1] = 0;
        expect(() => FilmStageSceneSchema.parse(scene)).toThrow("缩放");
    });

    test("ID 必须唯一，活动机位必须真实存在，颜色与可见性有类型约束", () => {
        const scene = filmStagePreset();
        scene.objects[1].id = scene.objects[0].id;
        expect(() => FilmStageSceneSchema.parse(scene)).toThrow("重复");
        expect(() => FilmStageSceneSchema.parse({ ...filmStagePreset(), activeCameraId: "missing-camera" })).toThrow("机位");
        expect(() => FilmStageSceneSchema.parse({ ...filmStagePreset(), activeCameraId: "actor-a" })).toThrow("机位");
        const color = filmStagePreset();
        color.objects[0].color = "red";
        expect(() => FilmStageSceneSchema.parse(color)).toThrow("颜色");
        expect(() => FilmStageSceneSchema.parse({ ...filmStagePreset(), objects: [] })).toThrow("物体");
    });

    test("FOV 仅用于机位且须在 15–100，普通物体不得携带该字段", () => {
        const scene = filmStagePreset();
        scene.objects.find((object) => object.kind === "camera")!.fov = 101;
        expect(() => FilmStageSceneSchema.parse(scene)).toThrow("FOV");
        const ordinary = filmStagePreset();
        ordinary.objects[0].fov = 46;
        expect(() => FilmStageSceneSchema.parse(ordinary)).toThrow("只有机位");
        const missing = filmStagePreset();
        delete missing.objects.find((object) => object.kind === "camera")!.fov;
        expect(() => FilmStageSceneSchema.parse(missing)).toThrow("FOV");
    });

    test("关键帧严格升序、禁止重复与超出时间轴，拒绝未知字段", () => {
        for (const times of [[2, 1], [1, 1], [-1], [11]]) {
            const scene = filmStagePreset();
            scene.objects[0].keyframes = times.map((time) => ({ time, ...transform }));
            expect(() => FilmStageSceneSchema.parse(scene)).toThrow();
        }
        const scene = filmStagePreset();
        scene.objects[0].keyframes = [{ time: 1, ...transform, easing: "custom" } as never];
        expect(() => FilmStageSceneSchema.parse(scene)).toThrow("关键帧");
        scene.objects[0].keyframes = Array.from({ length: 61 }, (_, index) => ({ time: index / 10, ...transform }));
        expect(() => FilmStageSceneSchema.parse(scene)).toThrow("最多 60");
    });

    test("多轨位置、旋转、缩放线性插值，中点与尾帧精确", () => {
        const keys = [
            { time: 0, ...transform },
            { time: 10, ...endTransform },
        ];
        expect(interpolateFilmStageTransform(keys, 5, transform)).toEqual({ position: [5, 2, -1], rotation: [0, 45, 10], scale: [2, 1.5, 1] });
        expect(interpolateFilmStageTransform(keys, 0, transform)).toMatchObject(transform);
        expect(interpolateFilmStageTransform(keys, 10, transform)).toMatchObject(endTransform);
        expect(interpolateFilmStageTransform(keys, 15, transform)).toMatchObject(endTransform);
        expect(interpolateFilmStageTransform([], 5, transform)).toBe(transform);
    });

    test("首关键帧之前使用初始变换参与插值，而非在起点瞬跳", () => {
        const keys = [{ time: 4, ...endTransform }];
        expect(interpolateFilmStageTransform(keys, 0, transform)).toBe(transform);
        expect(interpolateFilmStageTransform(keys, 2, transform)).toEqual({ position: [5, 2, -1], rotation: [0, 45, 10], scale: [2, 1.5, 1] });
    });

    test("关键帧按百分秒吸附、同刻替换、自动排序并保持原物体", () => {
        const object = newStageObject("actor", 0);
        const first = writeStageKeyframe(object, 5.004, transform);
        expect(first.keyframes[0].time).toBe(5);
        const replaced = writeStageKeyframe(first, 5.001, endTransform);
        expect(replaced.keyframes).toHaveLength(1);
        expect(replaced.keyframes[0]).toMatchObject(endTransform);
        const added = writeStageKeyframe(replaced, 1.235, transform);
        expect(added.keyframes.map((key) => key.time)).toEqual([1.24, 5]);
        expect(object.keyframes).toEqual([]);
    });

    test("60 帧上限仍允许替换已有时间点，拒绝第 61 帧", () => {
        const object = { ...newStageObject("camera", 0), keyframes: Array.from({ length: 60 }, (_, time) => ({ time: time / 10, ...transform })) };
        expect(writeStageKeyframe(object, 1, endTransform).keyframes).toHaveLength(60);
        expect(() => writeStageKeyframe(object, 8, transform)).toThrow("最多 60");
    });

    test("片场工程存背景和产出 resource 引用，不保存 data / blob / 外链", () => {
        const project = { ...createFilmStageProject(), background: image.storageKey, outputs: [{ ...image, kind: "image" as const, width: 1920, height: 1080 }] };
        expect(parseFilmStageProject(JSON.parse(JSON.stringify(project)))).toEqual(project);
        expect(filmStageStorageKeys(project)).toEqual([image.storageKey, image.storageKey]);
        for (const reference of ["blob:local", "data:image/png;base64,abc", "https://external.example/background.png", "resource:a?token=x"]) {
            expect(() => parseFilmStageProject({ ...project, background: reference })).toThrow("素材引用");
            expect(() => parseFilmStageProject({ ...project, outputs: [{ ...project.outputs[0], storageKey: reference }] })).toThrow("产出引用");
        }
        expect(() => parseFilmStageProject({ ...project, outputs: [{ ...project.outputs[0], width: 0 }] })).toThrow("宽");
        expect(() => parseFilmStageProject({ ...project, outputs: [{ ...project.outputs[0], kind: "audio" }] })).toThrow("产出引用");
    });
});
