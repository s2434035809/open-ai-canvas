import { App, Button } from "antd";
import { ArrowLeft, Clock3, Download, FolderPlus, Image as ImageIcon, LayoutGrid, Upload } from "lucide-react";
import { useCallback, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { ToolsHubTopBar } from "@/components/layout/tools-hub-top-bar";
import { saveToolOutputToWorkspace, type ToolOutputKind } from "./tool-canvas-handoff";
import { ToolImageSourcePickerModal, type ToolImagePickerTab } from "./tool-image-source-picker";

export type ToolExportPayload = {
    blob: Blob;
    filename: string;
    kind: ToolOutputKind;
    width?: number;
    height?: number;
};

export function triggerBlobDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function canvasToBlob(canvas: HTMLCanvasElement, mimeType = "image/png", quality = 0.92): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => {
                if (blob) resolve(blob);
                else reject(new Error("无法导出画布图像"));
            },
            mimeType,
            quality,
        );
    });
}

export function loadImageFromFile(file: File): Promise<{ img: HTMLImageElement; url: string; width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => resolve({ img, url, width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error(`无法解析图片：${file.name}`));
        };
        img.src = url;
    });
}

export function ToolUploadDropzone({
    accept = "image/*",
    label = "拖拽图片到此处，或通过下方任意方式选图",
    hint = "支持 PNG、JPG、WebP",
    multiple = false,
    onFiles,
}: {
    accept?: string;
    label?: string;
    hint?: string;
    multiple?: boolean;
    onFiles: (files: File[]) => void;
}) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [dragOver, setDragOver] = useState(false);
    const [pickerTab, setPickerTab] = useState<ToolImagePickerTab | null>(null);
    const supportsImagePicker = accept.includes("image");

    const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files || []);
        if (files.length) onFiles(files);
        event.target.value = "";
    };

    const handleDrop = (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        setDragOver(false);
        const files = Array.from(event.dataTransfer.files || []);
        if (files.length) onFiles(files);
    };

    return (
        <>
            <div
                className="tool-ws-dropzone"
                style={dragOver ? { borderColor: "var(--user-ink)", background: "var(--user-surface-hover)" } : undefined}
                onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
            >
                {!supportsImagePicker ? <Upload className="size-5" strokeWidth={1.75} aria-hidden="true" /> : null}
                <div style={{ fontWeight: 500, color: "var(--user-ink)" }}>{label}</div>
                {supportsImagePicker ? (
                    <div className="tool-ws-source-actions">
                        <button type="button" className="tool-ws-source-btn" onClick={() => setPickerTab("canvas")}>
                            <ImageIcon className="size-3.5" aria-hidden="true" />
                            <span>从画布选图</span>
                        </button>
                        <button type="button" className="tool-ws-source-btn" onClick={() => setPickerTab("history")}>
                            <Clock3 className="size-3.5" aria-hidden="true" />
                            <span>从历史选图</span>
                        </button>
                        <button type="button" className="tool-ws-source-btn" onClick={() => inputRef.current?.click()}>
                            <Upload className="size-3.5" aria-hidden="true" />
                            <span>上传本地图片</span>
                        </button>
                    </div>
                ) : (
                    <button type="button" className="tool-ws-source-btn" onClick={() => inputRef.current?.click()}>
                        <Upload className="size-3.5" aria-hidden="true" />
                        <span>选择本地文件</span>
                    </button>
                )}
                {hint ? <div className="tool-ws-section-hint">{hint}</div> : null}
                <input ref={inputRef} type="file" accept={accept} multiple={multiple} hidden onChange={handleChange} />
            </div>

            {supportsImagePicker ? <ToolImageSourcePickerModal open={pickerTab !== null} initialTab={pickerTab ?? "canvas"} onClose={() => setPickerTab(null)} onSelectFile={(file) => onFiles([file])} /> : null}
        </>
    );
}

export function ToolWorkspaceShell({
    title,
    description,
    panel,
    stage,
    singleColumn = false,
    extraActions,
    getExportPayload,
    exportDisabled = false,
    exportLabel = "导出结果",
}: {
    title: string;
    description: string;
    panel?: ReactNode;
    stage: ReactNode;
    singleColumn?: boolean;
    extraActions?: ReactNode;
    getExportPayload?: () => Promise<ToolExportPayload | null> | ToolExportPayload | null;
    exportDisabled?: boolean;
    exportLabel?: string;
}) {
    const navigate = useNavigate();
    const { message } = App.useApp();
    const [busyAction, setBusyAction] = useState<"download" | "asset" | "canvas" | null>(null);

    const runExport = useCallback(
        async (mode: "download" | "asset" | "canvas") => {
            if (!getExportPayload) return;
            setBusyAction(mode);
            try {
                const payload = await getExportPayload();
                if (!payload) {
                    message.warning("当前还没有可导出的结果");
                    return;
                }
                if (mode === "download") {
                    triggerBlobDownload(payload.blob, payload.filename);
                    message.success(`已导出 ${payload.filename}`);
                    return;
                }
                const result = await saveToolOutputToWorkspace({
                    blob: payload.blob,
                    filename: payload.filename,
                    kind: payload.kind,
                    toolTitle: title,
                    sendToCanvas: mode === "canvas",
                    width: payload.width,
                    height: payload.height,
                });
                if (mode === "asset") {
                    if (result.pendingRemoteUpload) {
                        message.warning("已暂存到本机素材库，云端同步稍后重试");
                    } else {
                        message.success("已保存到素材库");
                    }
                    return;
                }
                if (result.canvasId) {
                    message.success("已发送到画布，正在打开…");
                    navigate(`/canvas/${encodeURIComponent(result.canvasId)}`);
                }
            } catch (err) {
                message.error(err instanceof Error ? err.message : "操作失败，请重试");
            } finally {
                setBusyAction(null);
            }
        },
        [getExportPayload, message, navigate, title],
    );

    return (
        <div className="tool-ws-page">
            <ToolsHubTopBar active="tools" />
            <div className="tool-ws-header">
                <div className="tool-ws-header-left">
                    <button type="button" className="tool-ws-back-btn" onClick={() => navigate("/tools")}>
                        <ArrowLeft className="size-3.5" aria-hidden="true" />
                        <span>工具</span>
                    </button>
                    <div className="tool-ws-title-block">
                        <h1 className="tool-ws-title">{title}</h1>
                        <p className="tool-ws-desc">{description}</p>
                    </div>
                </div>

                <div className="tool-ws-header-actions">
                    {extraActions}
                    {getExportPayload ? (
                        <>
                            <Button icon={<Download className="size-4" />} disabled={exportDisabled || busyAction !== null} loading={busyAction === "download"} onClick={() => void runExport("download")}>
                                {exportLabel}
                            </Button>
                            <Button icon={<FolderPlus className="size-4" />} disabled={exportDisabled || busyAction !== null} loading={busyAction === "asset"} onClick={() => void runExport("asset")}>
                                存到素材库
                            </Button>
                            <Button type="primary" icon={<LayoutGrid className="size-4" />} disabled={exportDisabled || busyAction !== null} loading={busyAction === "canvas"} onClick={() => void runExport("canvas")}>
                                发送到画布
                            </Button>
                        </>
                    ) : null}
                </div>
            </div>

            <div className={`tool-ws-body${singleColumn ? " is-single" : ""}`}>
                {!singleColumn && panel ? (
                    <aside className="tool-ws-panel">
                        <div className="tool-ws-panel-inner">{panel}</div>
                    </aside>
                ) : null}
                <section className="tool-ws-stage">{stage}</section>
            </div>
        </div>
    );
}
