import { normalizeRunningHubCapability, type RunningHubWorkflow } from "@/stores/use-config-store";

export const SUITE_ROOT = "/plugins/design/suite";
export const ONLINE_TOOLS = ["ai-apps", "realtime", "color", "workflow"] as const;
export const APP_CATEGORIES = ["全部", "图像编辑", "图生视频", "动作迁移", "换装", "人像", "数字人", "照片修复", "分镜", "风格转换", "文生图", "文生视频", "高清增强", "视频编辑", "音频"] as const;
export const WORKFLOW_CATEGORIES = ["全部分类", "高清修复", "设计创作", "角色创作", "视频处理", "视频创作", "图片创作", "图像编辑"] as const;

type AppCategory = Exclude<(typeof APP_CATEGORIES)[number], "全部">;
type WorkflowCategory = Exclude<(typeof WORKFLOW_CATEGORIES)[number], "全部分类">;
export type SuiteMediaKind = "image" | "video" | "audio";
export type SuiteInputSlot = { key: string; label: string; kind: SuiteMediaKind; index: number; required: boolean; mask?: boolean };
type EntryCore = { id: string; title: string; description: string; mode: SuiteMediaKind; cover?: string };
export type SuitePreset = EntryCore & {
    source: "yingce-preset";
    category: AppCategory | WorkflowCategory;
    instruction: string;
    slots: readonly SuiteInputSlot[];
    promptRequired?: boolean;
    videoOperation?: "first_last_frame_to_video" | "video_edit" | "reference_to_video";
};
export type SuiteRunningHubApp = EntryCore & { source: "runninghub"; category: AppCategory | WorkflowCategory; workflow: RunningHubWorkflow };
export type SuiteApp = SuitePreset | SuiteRunningHubApp;

const image = (label: string, index = 0): SuiteInputSlot => ({ key: `image:${index}`, kind: "image", label, index, required: true });
const video = (label: string, index = 0): SuiteInputSlot => ({ key: `video:${index}`, kind: "video", label, index, required: true });
const cover = (name: string) => `/short-drama-styles/${name}.jpg`;

const builtInApps: Omit<SuitePreset, "source">[] = [
    {
        id: "video-motion-clone",
        title: "视频动作复刻",
        category: "动作迁移",
        mode: "video",
        cover: cover("wuxia-swordsman"),
        slots: [image("目标人物图"), video("动作参考视频")],
        videoOperation: "reference_to_video",
        description: "提取参考视频中的人物姿态、镜头运动与节奏，精准复刻到目标角色。",
        instruction: "提取参考视频的动作轨迹、节奏和机位变化，完整复刻到参考图片的人物身上，保持人物外貌、服装与环境一致。",
    },
    {
        id: "depth-ref-image",
        title: "深度参考图像创作",
        category: "图像编辑",
        mode: "image",
        cover: cover("space-opera"),
        slots: [image("空间深度参考"), { ...image("主体参考", 1), required: false }],
        description: "保留参考图的三维透视与景深结构，按描述重塑材质、光线与场景。",
        instruction: "严格保持第一张图的空间深度、透视关系与构图布局，结合可选主体参考与文字描述重建画面材质与布光。",
    },
    {
        id: "portrait-live-clip",
        title: "人像动态短片",
        category: "图生视频",
        mode: "video",
        cover: cover("urban-live-action"),
        slots: [image("人像首帧图")],
        description: "为静帧人像赋予自然呼吸感、微表情与电影级镜头推进。",
        instruction: "以输入人像为首帧生成自然细腻的动态短片，保持人物面部一致性，加入克制的眼神流动、微风发丝与平滑运镜。",
    },
    {
        id: "portrait-style-transfer",
        title: "人像造型迁移",
        category: "换装",
        mode: "image",
        cover: cover("palace-hanfu"),
        slots: [image("目标人物"), image("造型参考", 1)],
        description: "保留目标人物五官身份，完整迁移参考图的服装、妆发与布光造型。",
        instruction: "保留第一张图人物的真实五官与身份特征，迁移第二张图的整体穿搭、妆发造型与影棚布光质感。",
    },
    {
        id: "natural-face-swap",
        title: "自然人像换脸",
        category: "人像",
        mode: "image",
        cover: cover("film-noir"),
        slots: [image("目标场景人像"), image("面部参考", 1)],
        description: "融合肤色、光线与角度，实现自然无痕的人像面部替换。",
        instruction: "将第二张参考图的人物面部特征自然融合到第一张图的主体人物上，保持原图姿势、发型、服装、光影方向与皮肤质感自然统一。",
    },
    {
        id: "restore-photo",
        title: "老照片修复",
        category: "照片修复",
        mode: "image",
        cover: cover("era-nostalgia"),
        slots: [image("待修复照片")],
        description: "去除折痕、污渍和划痕，恢复照片的细节。",
        instruction: "修复照片的折痕、划痕和污渍，恢复主体细节，保留原人物身份、服饰和年代观感；不改变构图。",
    },
    {
        id: "anime-real",
        title: "动漫转写实",
        category: "风格转换",
        mode: "image",
        cover: cover("urban-live-action"),
        slots: [image("动漫原图")],
        description: "保留角色设定，转绘成自然写实的电影画面。",
        instruction: "以真人电影剧照质感写实转绘参考图；保留角色设计、构图和神态，材质与光线自然。",
    },
    {
        id: "try-on",
        title: "人物换装",
        category: "换装",
        mode: "image",
        cover: cover("palace-hanfu"),
        slots: [image("人物原图"), image("服装参考", 1)],
        description: "将参考服装自然地穿到人物身上。",
        instruction: "保留第一张图人物身份、姿势和构图，换上第二张图的衣服；准确还原服装细节与材质。",
    },
    {
        id: "replace-background",
        title: "背景替换",
        category: "图像编辑",
        mode: "image",
        cover: cover("space-opera"),
        slots: [image("主体原图")],
        promptRequired: true,
        description: "按描述更换背景，匹配主体的透视与光线。",
        instruction: "只替换参考图背景，保留主体和构图，令新背景透视、阴影和光照与主体一致。",
    },
    {
        id: "pose-sheet",
        title: "人物多姿势",
        category: "人像",
        mode: "image",
        cover: cover("shoujo-romance"),
        slots: [image("角色参考")],
        description: "在同一张设定图中展示同一角色的多种姿态。",
        instruction: "制作四格角色姿势设定图，保留角色五官、发型、服装和比例，分别呈现站立、行走、回望和坐姿。",
    },
    {
        id: "continuity-boards",
        title: "连续故事分镜",
        category: "分镜",
        mode: "image",
        cover: cover("ink-narrative"),
        slots: [image("角色或场景参考")],
        promptRequired: true,
        description: "根据故事梗概生成连贯的六格分镜。",
        instruction: "根据用户的故事梗概绘制横向三列两行的六格分镜，镜头顺序从左到右、从上到下，保持人物、场景和时空连续，不加文字。",
    },
    {
        id: "product-retouch",
        title: "商品精修",
        category: "图像编辑",
        mode: "image",
        cover: cover("food-healing"),
        slots: [image("商品原图")],
        description: "整理杂色与反光，保留真实产品结构和包装。",
        instruction: "进行商品摄影精修：清洁背景、处理杂光、强化真实材质；保持商品形状、比例、文案和标识准确。",
    },
    {
        id: "image-motion",
        title: "图生视频",
        category: "图生视频",
        mode: "video",
        cover: cover("fantasy-adventure"),
        slots: [image("起始参考图")],
        description: "给静态画面加上动作和镜头运动。",
        instruction: "以输入图像为起始画面，生成连贯的自然运动，稳定保持主体与画面风格。",
    },
    {
        id: "motion-reference",
        title: "动作迁移",
        category: "动作迁移",
        mode: "video",
        cover: cover("wuxia-swordsman"),
        slots: [image("人物参考"), video("动作参考")],
        videoOperation: "reference_to_video",
        description: "从参考视频提取动作，应用到新人物。",
        instruction: "将参考视频的肢体动作节奏和空间轨迹转移给参考图片的人物，保持角色身份和服装。",
    },
    {
        id: "avatar-scene",
        title: "数字人出镜",
        category: "数字人",
        mode: "video",
        cover: cover("cg-realistic"),
        slots: [image("出镜人物")],
        promptRequired: true,
        description: "让角色在稳定机位中自然出镜。",
        instruction: "参考人物身份和服装，制作固定半身机位的出镜镜头；加入克制的自然表情和手势，遵循用户描述。",
    },
    {
        id: "portrait-light",
        title: "人像重新布光",
        category: "人像",
        mode: "image",
        cover: cover("film-noir"),
        slots: [image("人像原图")],
        description: "调整面部补光、方向光与环境色。",
        instruction: "只改变参考照片的光照和色彩氛围，保留人物身份、肤质、动作及其余构图。",
    },
    {
        id: "film-look",
        title: "胶片风格转绘",
        category: "风格转换",
        mode: "image",
        cover: cover("retro-film"),
        slots: [image("画面原图")],
        description: "用克制的胶片颗粒和色彩重塑画面氛围。",
        instruction: "保持参考画面内容，赋予自然的电影胶片色彩、细颗粒以及柔和的高光过渡。",
    },
    {
        id: "concept-art",
        title: "场景概念图",
        category: "文生图",
        mode: "image",
        cover: cover("painterly-epic"),
        slots: [],
        promptRequired: true,
        description: "将场景设想转化为有空间关系的概念图。",
        instruction: "创作可用于电影美术开发的场景概念图，强调空间层次、主视觉与光线方向。",
    },
    {
        id: "title-clip",
        title: "文字生成动态镜头",
        category: "文生视频",
        mode: "video",
        cover: cover("future-tech"),
        slots: [],
        promptRequired: true,
        description: "从文字设计一条连贯的动态镜头。",
        instruction: "生成一条连贯镜头，遵循用户所定景别和运镜，保持光线和主体的跨帧一致性。",
    },
    {
        id: "detail-rebuild",
        title: "高清细节增强",
        category: "高清增强",
        mode: "image",
        cover: cover("watercolor"),
        slots: [image("待增强图片")],
        description: "重建细节与边缘，减少压缩和噪点。",
        instruction: "对原图做保真细节重建，减少压缩块及噪点，提高边缘清晰度，严格保持内容不变。",
    },
    {
        id: "video-restyle",
        title: "视频风格重塑",
        category: "视频编辑",
        mode: "video",
        cover: cover("black-white-noir"),
        slots: [video("原始视频")],
        promptRequired: true,
        videoOperation: "video_edit",
        description: "保持原有镜头运动，按描述修改画面风格。",
        instruction: "编辑参考视频的视觉风格，保持原始时间关系、主体和运镜，确保风格在所有帧一致。",
    },
    {
        id: "style-reference",
        title: "参考图风格迁移",
        category: "风格转换",
        mode: "image",
        cover: cover("neo-chinese"),
        slots: [image("待处理画面"), image("风格参考", 1)],
        description: "将参考画面的材质和色彩用于你的图像。",
        instruction: "保留第一张图的构图和主体，借鉴第二张图的色彩、光线、用笔和材质。",
    },
];

export const SUITE_APPS: readonly SuitePreset[] = builtInApps.map((entry) => ({ ...entry, source: "yingce-preset" }));

const app = (id: string) => SUITE_APPS.find((entry) => entry.id === id)!;
export const SUITE_WORKFLOWS: readonly SuitePreset[] = [
    { ...app("restore-photo"), id: "photo-repair", category: "高清修复" },
    { ...app("detail-rebuild"), id: "detail-upscale", title: "高清细节放大", category: "高清修复" },
    {
        id: "fashion-sketch",
        source: "yingce-preset",
        title: "服装线稿渲染",
        category: "设计创作",
        mode: "image",
        cover: cover("palace-hanfu"),
        slots: [image("服装线稿")],
        description: "将服装线稿渲染为穿着效果图。",
        instruction: "严格依据线稿的剪裁、轮廓和服装结构，渲染真实面料与穿着效果。",
    },
    {
        id: "interior-sketch",
        source: "yingce-preset",
        title: "室内线稿渲染",
        category: "设计创作",
        mode: "image",
        cover: cover("food-healing"),
        slots: [image("室内线稿")],
        description: "保留草图透视，建立室内光照和材质。",
        instruction: "将参考线稿渲染成室内设计效果图，保持透视、门窗与家具位置。",
    },
    {
        id: "character-turnaround",
        source: "yingce-preset",
        title: "角色多视角三视图",
        category: "角色创作",
        mode: "image",
        cover: cover("isekai-anime"),
        slots: [image("角色设定")],
        description: "在同一高度绘制角色正面、侧面与背面。",
        instruction: "生成并排正视、侧视、背视三视图，统一角色比例、服装细节和姿态，不使用透视夸张。",
    },
    {
        id: "first-last-frame",
        source: "yingce-preset",
        title: "首尾帧连续视频",
        category: "视频创作",
        mode: "video",
        cover: cover("space-opera"),
        slots: [image("首帧"), image("尾帧", 1)],
        videoOperation: "first_last_frame_to_video",
        description: "按照给定首尾帧生成自然的中间过渡。",
        instruction: "以第一张参考图为首帧，以第二张为尾帧，生成自然连续的中间动作和运镜。",
    },
    { ...app("image-motion"), id: "image-to-motion", title: "图片转动态视频", category: "视频创作" },
    {
        id: "edit-by-instruction",
        source: "yingce-preset",
        title: "指令改图",
        category: "图像编辑",
        mode: "image",
        cover: cover("ukiyo-e"),
        slots: [image("原图")],
        promptRequired: true,
        description: "根据描述局部修改图片。",
        instruction: "只修改用户明确指定的画面元素，保持其余构图、主体和光线。",
    },
    {
        id: "clean-subject",
        source: "yingce-preset",
        title: "主体抠图白底",
        category: "图像编辑",
        mode: "image",
        cover: cover("food-healing"),
        slots: [image("主体图片")],
        description: "提取主体并输出干净的白底商品图。",
        instruction: "提取原图主体，将背景变为纯白；准确保留边缘、细节、文字与颜色。",
    },
    {
        id: "blend-images",
        source: "yingce-preset",
        title: "多图元素融合",
        category: "图片创作",
        mode: "image",
        cover: cover("fantasy-3d"),
        slots: [image("主体图"), image("环境参考", 1), { ...image("辅助参考", 2), required: false }],
        description: "将多张图的元素组合进统一空间。",
        instruction: "根据提示融合参考图内容，以第一张为主体，匹配透视、光线和阴影。",
    },
    {
        id: "change-camera-view",
        source: "yingce-preset",
        title: "图像相机视角转换",
        category: "图片创作",
        mode: "image",
        cover: cover("period-live-action"),
        slots: [image("原始视角")],
        promptRequired: true,
        description: "按指定的俯仰或环绕角度重新构图。",
        instruction: "根据指示更改摄影角度，保持主体的三维结构、场景比例和光照连续。",
    },
    { ...app("anime-real"), id: "realistic-portrait", title: "人像写实风格转绘", category: "角色创作" },
    { ...app("video-restyle"), id: "video-style-edit", category: "视频处理" },
    {
        id: "seedvr2-upscale",
        source: "yingce-preset",
        title: "SeedVR2 高清细节放大",
        category: "高清修复",
        mode: "image",
        cover: cover("urban-live-action"),
        slots: [image("待放大图片")],
        description: "面向商业级画质重建的高清细节放大，保留原始构图与纹理。",
        instruction: "使用商业级高清细节重建标准放大输入图像，强化毛发、织物、边缘与微观纹理细节，严禁改变主体身份、文字与构图。",
    },
    {
        id: "qwen-photo-restore",
        source: "yingce-preset",
        title: "Qwen 老照片修复",
        category: "高清修复",
        mode: "image",
        cover: cover("era-nostalgia"),
        slots: [image("待修复老照片")],
        description: "智能去除折痕、噪点与偏色，恢复清晰人像与场景细节。",
        instruction: "修复输入老照片的折痕、划痕、模糊与偏色，自然还原清晰细节并忠实保留人物身份与构图。",
    },
    {
        id: "garment-sketch-render",
        source: "yingce-preset",
        title: "服装线稿渲染",
        category: "设计创作",
        mode: "image",
        cover: cover("palace-hanfu"),
        slots: [image("服装线稿")],
        description: "将服装设计线稿转化为写实棚拍成衣效果图。",
        instruction: "将输入服装线稿渲染为高清商业棚拍成衣图，精准保留版型、剪裁结构与装饰比例，质感自然高级。",
    },
    {
        id: "interior-sketch-render",
        source: "yingce-preset",
        title: "室内线稿渲染",
        category: "设计创作",
        mode: "image",
        cover: cover("space-opera"),
        slots: [image("室内线稿")],
        description: "将室内空间手绘或 CAD 线稿渲染为写实建筑摄影。",
        instruction: "将输入室内空间线稿渲染为真实建筑摄影效果图，严格保持透视结构、门窗比例与家具布局，光线自然通透。",
    },
    {
        id: "qwen-pose-transfer",
        source: "yingce-preset",
        title: "Qwen 姿势迁移",
        category: "角色创作",
        mode: "image",
        cover: cover("shoujo-romance"),
        slots: [image("主体人物"), image("目标姿势参考", 1)],
        description: "保持第一张人物外观，精准迁移第二张目标姿势。",
        instruction: "保留第一张图人物的面容、发型、服装与风格，严格迁移第二张图的人物肢体动作与朝向。",
    },
    {
        id: "qwen-character-multiview",
        source: "yingce-preset",
        title: "Qwen 角色多视角",
        category: "角色创作",
        mode: "image",
        cover: cover("fantasy-3d"),
        slots: [image("角色设定图")],
        description: "一键生成同一角色的正、侧、背三视图设定表。",
        instruction: "基于输入角色生成白底三视图角色设定表（正面、侧面、背面），严格保持五官、发型、服饰与比例完全一致。",
    },
];

export function runningHubApps(workflows: readonly RunningHubWorkflow[], enabled: boolean, capability: SuiteMediaKind = "image", forWorkflow = false): SuiteRunningHubApp[] {
    if (!enabled) return [];
    const seen = new Set<string>();
    return workflows
        .filter((workflow) => {
            const id = `${workflow.kind === "app" ? "app" : "workflow"}:${workflow.workflowId.trim()}`;
            if (!workflow.workflowId.trim() || seen.has(id)) return false;
            seen.add(id);
            return true;
        })
        .map((workflow) => {
            const mode = normalizeRunningHubCapability(workflow.capability, capability);
            const id = workflow.workflowId.trim();
            return {
                id: `rh-${workflow.kind === "app" ? "app" : "workflow"}-${id}`,
                title: workflow.title?.trim() || workflow.webappId?.trim() || id,
                description: workflow.description?.trim() || "根据已配置的工作流参数运行。",
                category: forWorkflow ? (mode === "video" ? "视频处理" : mode === "audio" ? "图片创作" : "高清修复") : mode === "video" ? "图生视频" : mode === "audio" ? "音频" : "图像编辑",
                mode,
                source: "runninghub",
                workflow,
            };
        });
}

export function filterSuiteCatalog<T extends SuiteApp>(entries: readonly T[], options: { query?: string; category?: string; favorites?: readonly string[]; usage?: Readonly<Record<string, number>>; sort?: "featured" | "recent" | "used" } = {}) {
    const query = options.query?.trim().toLocaleLowerCase();
    const result = entries.filter((entry) => {
        if (options.category && options.category !== "全部" && options.category !== "全部分类" && entry.category !== options.category) return false;
        if (options.favorites && !options.favorites.includes(entry.id)) return false;
        return !query || `${entry.title} ${entry.description} ${entry.category} ${entry.source === "runninghub" ? "RunningHub" : "影策"}`.toLocaleLowerCase().includes(query);
    });
    // Newly configured apps follow the curated entries in source order.
    if (options.sort === "recent") return result.reverse();
    if (options.sort === "used") return result.sort((left, right) => (options.usage?.[right.id] ?? 0) - (options.usage?.[left.id] ?? 0));
    return result;
}
