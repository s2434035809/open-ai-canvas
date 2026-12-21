import { App, Button, Input } from "antd";
import { Download, ExternalLink, Film, FolderPlus, Image as ImageIcon, LayoutGrid, Link2, Music, Search } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { buildMediaProxyUrl, fetchProxiedMediaBlob, parsePublicMediaUrl, type MediaParseItem, type MediaParseResult } from "@/services/api/media-tools";
import { saveToolOutputToWorkspace } from "../tool-canvas-handoff";
import { ToolWorkspaceShell, triggerBlobDownload } from "../tool-workspace-shell";

function formatBytes(bytes?: number) {
    if (!bytes || bytes <= 0) return "未知大小";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function MediaDownloadTool() {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const [urlInput, setUrlInput] = useState("");
    const [parsing, setParsing] = useState(false);
    const [errorText, setErrorText] = useState("");
    const [result, setResult] = useState<MediaParseResult | null>(null);
    const [busyUrl, setBusyUrl] = useState<string | null>(null);

    const handleParse = async () => {
        const trimmed = urlInput.trim();
        if (!trimmed) {
            message.warning("请先粘贴公开的媒体或网页链接");
            return;
        }
        setParsing(true);
        setErrorText("");
        try {
            const parsed = await parsePublicMediaUrl(trimmed);
            setResult(parsed);
            if (!parsed.items.length) {
                message.info("页面解析完成，但未发现可直接下载的图片或音视频资源");
            } else {
                message.success(`解析成功，发现 ${parsed.items.length} 个媒体资源`);
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : "链接解析失败";
            setErrorText(msg);
            setResult(null);
        } finally {
            setParsing(false);
        }
    };

    const handleDownload = (item: MediaParseItem) => {
        const href = buildMediaProxyUrl(item.url, item.filename, true);
        const a = document.createElement("a");
        a.href = href;
        a.download = item.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        message.success(`开始下载 ${item.filename}`);
    };

    const handleSaveToWorkspace = async (item: MediaParseItem, sendToCanvas: boolean) => {
        setBusyUrl(item.url);
        try {
            const fetched = await fetchProxiedMediaBlob(item.url, item.filename);
            const saved = await saveToolOutputToWorkspace({
                blob: fetched.blob,
                filename: item.filename,
                kind: item.kind,
                toolTitle: "媒体下载",
                sendToCanvas,
            });
            if (sendToCanvas && saved.canvasId) {
                message.success("已下载并发送到画布");
                navigate(`/canvas/${encodeURIComponent(saved.canvasId)}`);
            } else {
                message.success("已保存到影策素材库");
            }
        } catch (err) {
            message.error(err instanceof Error ? err.message : "转存失败");
        } finally {
            setBusyUrl(null);
        }
    };

    const handleLocalBlobDownload = async (item: MediaParseItem) => {
        setBusyUrl(item.url);
        try {
            const fetched = await fetchProxiedMediaBlob(item.url, item.filename);
            triggerBlobDownload(fetched.blob, item.filename);
            message.success(`已保存 ${item.filename}`);
        } catch {
            handleDownload(item);
        } finally {
            setBusyUrl(null);
        }
    };

    const stage = (
        <div style={{ maxWidth: 980, width: "100%", margin: "0 auto", display: "flex", flexDirection: "column", gap: 20 }}>
            {/* 链接输入卡片 */}
            <div style={{ background: "var(--user-surface)", border: "1px solid var(--user-border)", borderRadius: 12, padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: "var(--user-ink)" }}>粘贴公开链接（支持图片/视频/音频直链或含公开媒体的网页）</div>
                <div style={{ display: "flex", gap: 8 }}>
                    <Input
                        size="large"
                        prefix={<Link2 className="size-4" style={{ color: "var(--user-ink-soft)" }} />}
                        placeholder="https://example.com/demo.mp4 或公开文章/媒体页地址"
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        onPressEnter={() => void handleParse()}
                        allowClear
                    />
                    <Button type="primary" size="large" icon={<Search className="size-4" />} loading={parsing} onClick={() => void handleParse()}>
                        解析链接
                    </Button>
                </div>
                <div style={{ fontSize: 12, color: "var(--user-ink-soft)" }}>所有解析与下载均经过影策 Go 后端 SSRF 安全校验代理（仅放行公开 HTTP/HTTPS 媒体，单文件上限 128MB）。</div>
                {errorText ? <div style={{ fontSize: 12, color: "var(--palette-status-error, #dc2626)", padding: "8px 12px", borderRadius: 8, background: "rgba(220,38,38,0.08)" }}>{errorText}</div> : null}
            </div>

            {/* 解析结果列表 */}
            {result ? (
                <div style={{ background: "var(--user-surface)", border: "1px solid var(--user-border)", borderRadius: 12, padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, borderBottom: "1px solid var(--user-border)", paddingBottom: 12 }}>
                        <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--user-ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{result.title}</div>
                            <div style={{ fontSize: 12, color: "var(--user-ink-muted)", marginTop: 2 }}>
                                来源：{result.platform} · 解析模式：{result.parserSource} · 共 {result.items.length} 项
                            </div>
                        </div>
                        <a href={result.sourceUrl} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--user-ink-muted)" }}>
                            <ExternalLink className="size-3.5" /> 原链接
                        </a>
                    </div>

                    {result.items.length === 0 ? (
                        <div style={{ padding: 24, textAlign: "center", color: "var(--user-ink-muted)", fontSize: 13 }}>未在该链接页面中提取到公开图片或音视频流。</div>
                    ) : (
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 14 }}>
                            {result.items.map((item) => {
                                const proxySrc = buildMediaProxyUrl(item.url, item.filename, false);
                                const isBusy = busyUrl === item.url;
                                return (
                                    <div
                                        key={item.url}
                                        style={{
                                            border: "1px solid var(--user-border)",
                                            borderRadius: 10,
                                            overflow: "hidden",
                                            background: "var(--user-page-bg)",
                                            display: "flex",
                                            flexDirection: "column",
                                        }}
                                    >
                                        <div style={{ aspectRatio: "16 / 9", background: "var(--user-surface-muted)", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                                            {item.kind === "image" ? (
                                                <img src={proxySrc} alt={item.filename} style={{ width: "100%", height: "100%", objectFit: "cover" }} loading="lazy" />
                                            ) : item.kind === "video" ? (
                                                <video src={proxySrc} controls muted playsInline style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                                            ) : (
                                                <div style={{ padding: 16, width: "100%", textAlign: "center" }}>
                                                    <Music className="size-8" style={{ margin: "0 auto 8px", color: "var(--user-ink-muted)" }} />
                                                    <audio src={proxySrc} controls style={{ width: "100%" }} />
                                                </div>
                                            )}
                                        </div>

                                        <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                                            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600, color: "var(--user-ink)" }}>
                                                {item.kind === "image" ? <ImageIcon className="size-3.5" /> : item.kind === "video" ? <Film className="size-3.5" /> : <Music className="size-3.5" />}
                                                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.filename}</span>
                                            </div>
                                            <div style={{ fontSize: 11, color: "var(--user-ink-soft)", fontFamily: "var(--font-mono)" }}>
                                                {item.quality || item.kind.toUpperCase()} · {formatBytes(item.sizeBytes)}
                                            </div>
                                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                                                <Button size="small" icon={<Download className="size-3.5" />} loading={isBusy} onClick={() => void handleLocalBlobDownload(item)}>
                                                    下载
                                                </Button>
                                                <Button size="small" icon={<FolderPlus className="size-3.5" />} loading={isBusy} onClick={() => void handleSaveToWorkspace(item, false)}>
                                                    存素材
                                                </Button>
                                                <Button size="small" type="primary" icon={<LayoutGrid className="size-3.5" />} loading={isBusy} onClick={() => void handleSaveToWorkspace(item, true)}>
                                                    送画布
                                                </Button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            ) : null}
        </div>
    );

    return <ToolWorkspaceShell title="媒体下载" description="粘贴公开链接，解析画质，下载后送到画布。" stage={stage} singleColumn />;
}
