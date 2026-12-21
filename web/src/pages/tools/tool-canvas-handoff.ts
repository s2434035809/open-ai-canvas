import { createCanvasNode } from "@/lib/canvas/canvas-project-domain";
import { fitImageNodeSize, fitNodeSize, VIDEO_NODE_MAX_SIZE } from "@/lib/canvas/canvas-node-size";
import { imageMetadata, videoMetadata, audioMetadata } from "@/lib/canvas/canvas-generation-task-sync";
import { uploadImage } from "@/services/image-storage";
import { uploadMediaFile } from "@/services/file-storage";
import { createCanvasProjectWithRemoteSync, saveRemoteAssetsNow, saveRemoteUserDataNow } from "@/services/user-data-sync";
import { useAssetStore } from "@/stores/use-asset-store";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

export type ToolOutputKind = "image" | "video" | "audio";

export type ToolHandoffResult = {
    assetId: string;
    canvasId?: string;
    pendingRemoteUpload?: boolean;
    warning?: string;
};

/**
 * 将工具产出保存到影策素材库，并可选一键插入最近画布（或新建画布）打开。
 */
export async function saveToolOutputToWorkspace(options: { blob: Blob; filename: string; kind: ToolOutputKind; toolTitle: string; sendToCanvas?: boolean; canvasId?: string; width?: number; height?: number }): Promise<ToolHandoffResult> {
    const { blob, filename, kind, toolTitle, sendToCanvas = false } = options;
    const assetStore = useAssetStore.getState();
    const title = filename.replace(/\.[^/.]+$/, "") || toolTitle;
    let assetId = "";
    let pendingRemoteUpload = false;
    let warning: string | undefined;
    let canvasNode: CanvasNodeData | null = null;

    if (kind === "image") {
        const file = new File([blob], /\.(png|jpe?g|webp|svg)$/i.test(filename) ? filename : `${filename}.png`, {
            type: blob.type || "image/png",
        });
        const uploaded = await uploadImage(file, undefined, options.width && options.height ? { width: options.width, height: options.height } : undefined);
        pendingRemoteUpload = Boolean(uploaded.pendingRemoteUpload);
        warning = uploaded.remoteUploadError;
        assetId = assetStore.addAsset({
            kind: "image",
            title,
            coverUrl: uploaded.url,
            tags: ["工具中心", toolTitle],
            source: `tool:${toolTitle}`,
            data: {
                dataUrl: uploaded.url,
                storageKey: uploaded.storageKey,
                width: uploaded.width,
                height: uploaded.height,
                bytes: uploaded.bytes,
                mimeType: uploaded.mimeType,
            },
        });
        const size = fitImageNodeSize(uploaded.width, uploaded.height);
        const created = createCanvasNode(CanvasNodeType.Image, { x: 360, y: 300 }, { ...imageMetadata(uploaded), assetId });
        canvasNode = { ...created, title, width: size.width, height: size.height };
    } else if (kind === "video") {
        const file = new File([blob], filename, { type: blob.type || "video/mp4" });
        const uploaded = await uploadMediaFile(file, "video");
        pendingRemoteUpload = Boolean(uploaded.pendingRemoteUpload);
        warning = uploaded.remoteUploadError;
        assetId = assetStore.addAsset({
            kind: "video",
            title,
            coverUrl: uploaded.url,
            tags: ["工具中心", toolTitle],
            source: `tool:${toolTitle}`,
            data: {
                url: uploaded.url,
                storageKey: uploaded.storageKey,
                width: options.width || 1280,
                height: options.height || 720,
                bytes: uploaded.bytes,
                mimeType: uploaded.mimeType,
            },
        });
        const size = fitNodeSize(options.width || 1280, options.height || 720, VIDEO_NODE_MAX_SIZE.width, VIDEO_NODE_MAX_SIZE.height);
        const created = createCanvasNode(CanvasNodeType.Video, { x: 360, y: 300 }, { ...videoMetadata(uploaded), assetId });
        canvasNode = { ...created, title, width: size.width, height: size.height };
    } else {
        const file = new File([blob], filename, { type: blob.type || "audio/mpeg" });
        const uploaded = await uploadMediaFile(file, "audio");
        pendingRemoteUpload = Boolean(uploaded.pendingRemoteUpload);
        warning = uploaded.remoteUploadError;
        assetId = assetStore.addAsset({
            kind: "audio",
            title,
            coverUrl: "",
            tags: ["工具中心", toolTitle],
            source: `tool:${toolTitle}`,
            data: {
                url: uploaded.url,
                storageKey: uploaded.storageKey,
                bytes: uploaded.bytes,
                mimeType: uploaded.mimeType,
            },
        });
        const created = createCanvasNode(CanvasNodeType.Audio, { x: 360, y: 300 }, { ...audioMetadata(uploaded), assetId });
        canvasNode = { ...created, title };
    }

    try {
        await saveRemoteAssetsNow();
    } catch {
        // 同步队列已保留重试，保留本地结果不阻断
    }

    if (!sendToCanvas || !canvasNode) {
        return { assetId, pendingRemoteUpload, warning };
    }

    const canvasStore = useCanvasStore.getState();
    const targetProject = options.canvasId ? canvasStore.projects.find((p) => p.id === options.canvasId) : [...canvasStore.projects].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))[0];

    if (targetProject) {
        const existingNodes = targetProject.nodes || [];
        const maxRight = existingNodes.reduce((acc, node) => Math.max(acc, (node.position?.x || 0) + (node.width || 320)), 0);
        const placedNode: CanvasNodeData = {
            ...canvasNode,
            position: existingNodes.length ? { x: maxRight + 64, y: existingNodes[0]?.position?.y ?? 140 } : { x: 160, y: 140 },
        };
        canvasStore.updateProject(targetProject.id, { nodes: [...existingNodes, placedNode] });
        try {
            await saveRemoteUserDataNow(targetProject.id);
        } catch {
            // 本地已更新，云端队列后续同步
        }
        return { assetId, canvasId: targetProject.id, pendingRemoteUpload, warning };
    }

    const created = await createCanvasProjectWithRemoteSync(`${toolTitle} · 画布`, undefined, {
        nodes: [canvasNode],
        connections: [],
    });
    return { assetId, canvasId: created.id, pendingRemoteUpload, warning: warning || (created.syncError ? "画布已在本机创建，云端同步稍后重试" : undefined) };
}
