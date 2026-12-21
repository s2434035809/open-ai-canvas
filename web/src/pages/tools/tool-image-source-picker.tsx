import { App, Input, Spin } from "antd";
import { Clock3, Image as ImageIcon, LayoutGrid, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { AppModal } from "@/components/ui/product/app-modal";
import { cn } from "@/lib/utils";
import { resolveImageUrl } from "@/services/image-storage";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { useAssetStore, type ImageAsset } from "@/stores/use-asset-store";
import { CanvasNodeType } from "@/types/canvas";

export type ToolImagePickerTab = "canvas" | "history";

type PickableImageEntry = {
    id: string;
    title: string;
    subtitle: string;
    rawUrl: string;
    storageKey?: string;
    mimeType?: string;
};

async function urlToImageFile(url: string, title: string, fallbackMime = "image/png"): Promise<File> {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`无法读取图片资源（HTTP ${response.status}）`);
    }
    const blob = await response.blob();
    const mime = blob.type && blob.type.startsWith("image/") ? blob.type : fallbackMime;
    const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
    const safeName = (title || "image").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60);
    const filename = /\.(png|jpe?g|webp)$/i.test(safeName) ? safeName : `${safeName}.${ext}`;
    return new File([blob], filename, { type: mime });
}

export function ToolImageSourcePickerModal({ open, initialTab = "canvas", onClose, onSelectFile }: { open: boolean; initialTab?: ToolImagePickerTab; onClose: () => void; onSelectFile: (file: File) => void }) {
    const { message } = App.useApp();
    const projects = useCanvasStore((state) => state.projects);
    const assets = useAssetStore((state) => state.assets);
    const [tab, setTab] = useState<ToolImagePickerTab>(initialTab);
    const [search, setSearch] = useState("");
    const [resolvedUrls, setResolvedUrls] = useState<Record<string, string>>({});
    const [pickingId, setPickingId] = useState<string | null>(null);

    useEffect(() => {
        if (open) {
            setTab(initialTab);
            setSearch("");
        }
    }, [initialTab, open]);

    const canvasEntries = useMemo<PickableImageEntry[]>(() => {
        const sortedProjects = [...projects].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
        const list: PickableImageEntry[] = [];
        for (const project of sortedProjects) {
            const projectTitle = project.title?.trim() || "未命名画布";
            for (const node of project.nodes || []) {
                if (node.type !== CanvasNodeType.Image) continue;
                const meta = node.metadata as { content?: string; storageKey?: string; previewContent?: string; mimeType?: string } | undefined;
                const rawUrl = meta?.content || meta?.previewContent || "";
                const storageKey = meta?.storageKey;
                if (!rawUrl && !storageKey) continue;
                list.push({
                    id: `canvas:${project.id}:${node.id}`,
                    title: node.title?.trim() || "画布图片",
                    subtitle: projectTitle,
                    rawUrl,
                    storageKey,
                    mimeType: meta?.mimeType,
                });
            }
        }
        return list;
    }, [projects]);

    const historyEntries = useMemo<PickableImageEntry[]>(() => {
        return [...assets]
            .filter((asset): asset is ImageAsset => asset.kind === "image")
            .sort((a, b) => (b.updatedAt || b.createdAt || "").localeCompare(a.updatedAt || a.createdAt || ""))
            .map((asset) => ({
                id: `asset:${asset.id}`,
                title: asset.title?.trim() || "历史图片",
                subtitle: asset.source?.replace(/^tool:/, "工具 · ") || "资产库",
                rawUrl: asset.data?.dataUrl || asset.coverUrl || "",
                storageKey: asset.data?.storageKey,
                mimeType: asset.data?.mimeType,
            }))
            .filter((item) => Boolean(item.rawUrl || item.storageKey));
    }, [assets]);

    const activeEntries = tab === "canvas" ? canvasEntries : historyEntries;
    const filteredEntries = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return activeEntries.slice(0, 60);
        return activeEntries.filter((item) => item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q)).slice(0, 60);
    }, [activeEntries, search]);

    useEffect(() => {
        if (!open || filteredEntries.length === 0) return;
        let cancelled = false;
        const resolveBatch = async () => {
            const updates: Record<string, string> = {};
            for (const entry of filteredEntries) {
                if (resolvedUrls[entry.id]) continue;
                if (entry.storageKey) {
                    try {
                        const url = await resolveImageUrl(entry.storageKey, entry.rawUrl);
                        if (url) updates[entry.id] = url;
                    } catch {
                        if (entry.rawUrl) updates[entry.id] = entry.rawUrl;
                    }
                } else if (entry.rawUrl) {
                    updates[entry.id] = entry.rawUrl;
                }
            }
            if (!cancelled && Object.keys(updates).length > 0) {
                setResolvedUrls((prev) => ({ ...prev, ...updates }));
            }
        };
        void resolveBatch();
        return () => {
            cancelled = true;
        };
    }, [filteredEntries, open, resolvedUrls]);

    const handlePick = async (entry: PickableImageEntry) => {
        const url = resolvedUrls[entry.id] || entry.rawUrl;
        if (!url) {
            message.warning("该图片尚未完成加载，请稍后再试");
            return;
        }
        setPickingId(entry.id);
        try {
            const file = await urlToImageFile(url, entry.title, entry.mimeType);
            onSelectFile(file);
            onClose();
        } catch (err) {
            message.error(err instanceof Error ? err.message : "读取图片失败");
        } finally {
            setPickingId(null);
        }
    };

    return (
        <AppModal
            open={open}
            onCancel={onClose}
            centered
            footer={null}
            width="min(760px, calc(100vw - 32px))"
            title={
                <div className="tool-picker-head">
                    <div className="tool-picker-tabs" role="tablist" aria-label="图片来源">
                        <button type="button" role="tab" aria-selected={tab === "canvas"} className={cn("tool-picker-tab", tab === "canvas" && "is-active")} onClick={() => setTab("canvas")}>
                            <LayoutGrid className="size-3.5" aria-hidden="true" />
                            <span>从画布选图 ({canvasEntries.length})</span>
                        </button>
                        <button type="button" role="tab" aria-selected={tab === "history"} className={cn("tool-picker-tab", tab === "history" && "is-active")} onClick={() => setTab("history")}>
                            <Clock3 className="size-3.5" aria-hidden="true" />
                            <span>从历史选图 ({historyEntries.length})</span>
                        </button>
                    </div>
                </div>
            }
        >
            <div className="tool-picker-body">
                <Input
                    allowClear
                    value={search}
                    prefix={<Search className="size-3.5 opacity-55" aria-hidden="true" />}
                    placeholder={tab === "canvas" ? "按图片名称或所属画布搜索..." : "按标题或来源搜索历史图片..."}
                    onChange={(event) => setSearch(event.target.value)}
                />

                {filteredEntries.length > 0 ? (
                    <div className="tool-picker-grid">
                        {filteredEntries.map((entry) => {
                            const src = resolvedUrls[entry.id] || entry.rawUrl;
                            const isBusy = pickingId === entry.id;
                            return (
                                <button key={entry.id} type="button" className="tool-picker-card" disabled={Boolean(pickingId)} onClick={() => void handlePick(entry)}>
                                    <div className="tool-picker-thumb">
                                        {src ? <img src={src} alt={entry.title} loading="lazy" /> : <ImageIcon className="size-5 opacity-40" aria-hidden="true" />}
                                        {isBusy ? (
                                            <div className="tool-picker-busy">
                                                <Spin size="small" />
                                            </div>
                                        ) : null}
                                    </div>
                                    <div className="tool-picker-meta">
                                        <strong title={entry.title}>{entry.title}</strong>
                                        <span title={entry.subtitle}>{entry.subtitle}</span>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <div className="tool-picker-empty">
                        <ImageIcon className="size-6 opacity-40" aria-hidden="true" />
                        <p>{tab === "canvas" ? "当前画布中还没有可选的图片节点，可以切换到「从历史选图」或上传本地图片。" : "资产库和历史记录中还没有图片，可以直接上传本地图片。"}</p>
                    </div>
                )}
            </div>
        </AppModal>
    );
}
