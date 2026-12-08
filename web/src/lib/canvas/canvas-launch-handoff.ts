import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import type { AgentMediaChoice, AgentPermissionMode, AgentRunMediaSettings } from "@/services/api/agent";

export type CanvasLaunchMode = "creation" | "asset";

export type CanvasLaunchHandoff = {
    mode: CanvasLaunchMode;
    prompt: string;
    displayPrompt: string;
    permissionMode: AgentPermissionMode;
    model: string;
    assetMediaKind?: "image" | "video" | "audio";
    /** 保留资产页所选模型；音频和本地自定义渠道通过提示词传递选择。 */
    assetModel?: string;
    assetParameters?: Pick<AgentMediaChoice, "size" | "imageResolution" | "quality" | "count" | "durationSeconds">;
    mediaSettings?: AgentRunMediaSettings;
    files: File[];
    assetPayloads: InsertAssetPayload[];
};

// File 只随这次页面跳转留在内存；消费时立即移除，StrictMode 重跑 effect 不会再次启动。
const pendingLaunches = new Map<string, CanvasLaunchHandoff>();

export function setCanvasLaunchHandoff(canvasId: string, handoff: CanvasLaunchHandoff) {
    pendingLaunches.set(canvasId, handoff);
}

export function consumeCanvasLaunchHandoff(canvasId: string): CanvasLaunchHandoff | undefined {
    const handoff = pendingLaunches.get(canvasId);
    pendingLaunches.delete(canvasId);
    return handoff;
}

type CanvasLaunchActions = {
    isCurrent: () => boolean;
    insertFiles: (files: File[]) => { nodeIds: string[]; uploads: Promise<string | null>[] };
    insertAssets: (payloads: InsertAssetPayload[]) => Promise<string[]>;
    onReady: (handoff: CanvasLaunchHandoff, nodeIds: string[]) => void;
    onFailure: (handoff: CanvasLaunchHandoff, nodeIds: string[], error: unknown) => void;
};

export function scheduleCanvasLaunchHandoff(canvasId: string, actions: CanvasLaunchActions) {
    let active = true;
    const isCurrent = () => active && actions.isCurrent();
    // StrictMode 的首次 setup 会先 cleanup；延后一拍再消费，避免把首条请求交给已失效的上传会话。
    const completion = Promise.resolve().then(async () => {
        if (!isCurrent()) return;
        const handoff = consumeCanvasLaunchHandoff(canvasId);
        if (!handoff) return;
        const nodeIds: string[] = [];
        try {
            const files = actions.insertFiles(handoff.files);
            nodeIds.push(...files.nodeIds);
            const uploads = Promise.allSettled(files.uploads);
            const assetIds = handoff.assetPayloads.length ? await actions.insertAssets(handoff.assetPayloads) : [];
            nodeIds.push(...assetIds);
            const results = await uploads;
            if (!isCurrent()) return;
            if (handoff.assetPayloads.length && !assetIds.length) throw new Error("参考资产未能插入画布，请重新选择后发送");
            if (results.some((result) => result.status === "rejected" || !result.value)) throw new Error("参考文件上传失败，请在画布中处理后再发送");
            actions.onReady(handoff, nodeIds);
        } catch (error) {
            if (isCurrent()) actions.onFailure(handoff, nodeIds, error);
        }
    });
    return {
        completion,
        cancel: () => {
            active = false;
        },
    };
}

export function deriveCanvasTitleFromPrompt(prompt: string, mode: CanvasLaunchMode, fallbackIndex: number): string {
    const title = prompt
        .replace(/@\[skill:[^\]]+\]/gu, " ")
        .replace(/\s+/gu, " ")
        .trim();
    if (!title) return `${mode === "asset" ? "影视资产" : "影视创作"} ${fallbackIndex}`;
    const characters = Array.from(title);
    return characters.length > 24 ? `${characters.slice(0, 23).join("")}…` : title;
}

export function buildCanvasLaunchPrompt(prompt: string, mode: CanvasLaunchMode, options?: Pick<CanvasLaunchHandoff, "assetMediaKind" | "assetModel" | "assetParameters" | "mediaSettings">): string {
    const request = prompt.trim();
    if (mode === "creation") return request || "请结合参考素材，帮我梳理创作方向并开始影视创作。";
    const kind = options?.assetMediaKind;
    const label = kind === "video" ? "视频" : kind === "audio" ? "音频" : "图片";
    const mediaChoice = kind === "image" ? options?.mediaSettings?.image : kind === "video" ? options?.mediaSettings?.video : undefined;
    const choice = options?.assetParameters ?? (mediaChoice?.parameterMode === "manual" ? mediaChoice : undefined);
    const parameters = choice ? [choice.size && `画面尺寸或比例 ${choice.size}`, choice.imageResolution && `分辨率 ${choice.imageResolution}`, choice.quality && `画质或档位 ${choice.quality}`, choice.count !== undefined && `生成数量 ${choice.count}`, choice.durationSeconds !== undefined && `时长 ${choice.durationSeconds} 秒`].filter(Boolean) : [];
    return [
        kind === "audio"
            ? "当前任务是影视资产设定。根据用户需求和参考素材，在画布上生成可复用的音频资产，明确声音内容、音色、节奏和使用场景，保持声音风格一致。按已选执行权限推进创作。"
            : kind === "video"
              ? "当前任务是影视资产设定。根据用户需求和参考素材，在画布上生成可复用的视频资产，明确主体、场景、动作、镜头运动和时间连续性，保持人物、空间与视觉风格一致。按已选执行权限推进创作。"
              : "当前任务是影视资产设定。根据用户需求和参考素材，明确角色、场景、道具或服装的视觉设定与可复用制作规格，优先保持造型、材质、比例和风格一致。角色资产按需要规划三视图与细节，场景或道具按需要规划结构、尺度和关键视角。信息不足时先询问关键问题，再按已选执行权限推进画布上的创作。",
        ...(kind ? [`本次资产模态：${label}（${kind}）。严格围绕${label}资产生成，不擅自替换为其他模态的成品。`] : []),
        ...(options?.assetModel ? [`用户选择的${label}模型：${options.assetModel}。`] : []),
        ...(parameters.length ? [`用户手动指定参数：${parameters.join("；")}。生成时严格使用这些设置，不自动改写。`] : []),
        `用户需求：\n${request || (kind === "audio" ? "请基于参考素材梳理可复用的音频资产，并明确声音设计和使用场景。" : kind === "video" ? "请基于参考素材梳理可复用的视频资产，并明确镜头与动作方案。" : "请基于参考素材梳理影视资产设定，并提出适合继续制作的视觉方案。")}`,
    ].join("\n\n");
}
