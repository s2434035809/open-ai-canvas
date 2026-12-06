import { useEffect, useState } from "react";
import { Check, ClipboardCopy, Download, Globe, ImagePlus, Scissors, Sparkles, X } from "lucide-react";

import { buildClipperBookmarkletHref, CLIPPER_EXTENSION_VERSION, downloadYingceClipperExtension } from "./art-clipper-extension";
import { clearClipperExtensionConfirmed, markClipperExtensionConfirmed, useClipperExtensionStatus } from "./use-clipper-extension-status";

export function ArtClipperInstallModal({ open, onClose, onPasteClipboard }: { open: boolean; onClose: () => void; onPasteClipboard?: () => void }) {
    const [downloading, setDownloading] = useState(false);
    const [downloaded, setDownloaded] = useState(false);
    const [copiedExtUrl, setCopiedExtUrl] = useState(false);
    const { installed, version, autoDetected } = useClipperExtensionStatus();

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [open, onClose]);

    if (!open) return null;

    const handleDownload = async () => {
        setDownloading(true);
        try {
            await downloadYingceClipperExtension();
            setDownloaded(true);
        } finally {
            setDownloading(false);
        }
    };

    const handleCopyChromeUrl = () => {
        try {
            void navigator.clipboard?.writeText("chrome://extensions/");
            setCopiedExtUrl(true);
            setTimeout(() => setCopiedExtUrl(false), 1800);
        } catch {
            /* ignore */
        }
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label="安装网页图片采集插件"
            onClick={onClose}
            style={{
                position: "fixed",
                inset: 0,
                zIndex: 1600,
                background: "rgba(0,0,0,0.72)",
                backdropFilter: "blur(6px)",
                display: "grid",
                placeItems: "center",
                padding: 16,
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                style={{
                    width: "100%",
                    maxWidth: 540,
                    borderRadius: 18,
                    background: "#18181c",
                    border: "1px solid rgba(255,255,255,0.12)",
                    boxShadow: "0 24px 64px rgba(0,0,0,0.75)",
                    color: "#e4e4e7",
                    overflow: "hidden",
                }}
            >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                    <strong style={{ fontSize: 15, color: "#ffffff" }}>{installed ? "网页图片采集插件（小影剪藏 · 已就绪）" : "安装网页图片采集插件（小影剪藏）"}</strong>
                    <button
                        type="button"
                        aria-label="关闭弹窗"
                        onClick={onClose}
                        style={{ width: 28, height: 28, borderRadius: 999, border: 0, background: "rgba(255,255,255,0.08)", color: "#e4e4e7", display: "grid", placeItems: "center", cursor: "pointer" }}
                    >
                        <X size={15} />
                    </button>
                </div>

                <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14, fontSize: 13 }}>
                    <div style={{ padding: 14, borderRadius: 12, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)" }}>
                        {(() => {
                            const needsUpgrade = Boolean(autoDetected && version && version !== CLIPPER_EXTENSION_VERSION);
                            return (
                                <>
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 8 }}>
                                        <strong style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14, color: "#ffffff" }}>
                                            <Sparkles size={15} /> Chrome / Edge 浏览器扩展（v{CLIPPER_EXTENSION_VERSION}）
                                        </strong>
                                        <span
                                            style={{
                                                fontSize: 11,
                                                padding: "2px 8px",
                                                borderRadius: 999,
                                                background: needsUpgrade ? "rgba(245,158,11,0.22)" : installed ? "rgba(34,197,94,0.22)" : "rgba(34,197,94,0.16)",
                                                color: needsUpgrade ? "#fde68a" : "#86efac",
                                            }}
                                        >
                                            {needsUpgrade
                                                ? `⚠ 检测到旧版 v${version} · 请更新至 v${CLIPPER_EXTENSION_VERSION}`
                                                : installed
                                                  ? autoDetected
                                                      ? `✓ 已自动检测到扩展 v${version}`
                                                      : "✓ 已确认安装"
                                                  : "高亮框选 + 穿透遮罩 + 右键采图"}
                                        </span>
                                    </div>
                                    <p style={{ margin: "0 0 12px", fontSize: 12.5, lineHeight: 1.55, color: "rgba(255,255,255,0.72)" }}>
                                        安装后，在任意外部网站（小红书、Pinterest、花瓣、电商页等）<strong>悬停图片会在左下角稳定显示「Save to 影策」按钮</strong>
                                        （绝不在影策站内乱跳/误触），同时支持 <strong>右键图片 →「存进影策画板」</strong>；需要批量连续点选时可按 <strong>Alt+Shift+C</strong> 开启框选（按 Esc 退出）。
                                    </p>
                                    <button
                                        type="button"
                                        disabled={downloading}
                                        onClick={() => void handleDownload()}
                                        style={{
                                            width: "100%",
                                            height: 38,
                                            borderRadius: 10,
                                            border: installed && !needsUpgrade ? "1px solid rgba(255,255,255,0.18)" : 0,
                                            background: installed && !needsUpgrade ? "rgba(255,255,255,0.08)" : "#ffffff",
                                            color: installed && !needsUpgrade ? "#ffffff" : "#111113",
                                            fontSize: 13,
                                            fontWeight: 600,
                                            display: "inline-flex",
                                            alignItems: "center",
                                            justifyContent: "center",
                                            gap: 8,
                                            cursor: "pointer",
                                        }}
                                    >
                                        {downloaded ? <Check size={15} /> : <Download size={15} />}
                                        <span>
                                            {downloading
                                                ? "正在打包扩展…"
                                                : downloaded
                                                  ? `已下载 v${CLIPPER_EXTENSION_VERSION} 安装包（解压覆盖并在 chrome://extensions 点刷新）`
                                                  : needsUpgrade
                                                    ? `立即更新浏览器扩展至最新版（v${CLIPPER_EXTENSION_VERSION} · 修复站内触发与悬停乱跳）`
                                                    : installed
                                                      ? `重新下载最新扩展安装包（v${CLIPPER_EXTENSION_VERSION}）`
                                                      : `下载浏览器扩展安装包（v${CLIPPER_EXTENSION_VERSION} · yingce-clipper-extension.zip）`}
                                        </span>
                                    </button>
                                </>
                            );
                        })()}
                        <div style={{ marginTop: 10, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                            <span style={{ fontSize: 11.5, color: "rgba(255,255,255,0.55)" }}>
                                {installed ? "已标记扩展就绪，不再反复弹出安装引导。" : `若您已装过扩展可直接点右侧确认，或下载 v${CLIPPER_EXTENSION_VERSION.slice(0, 3)} 更新悬浮按钮与右键存图：`}
                            </span>
                            <button
                                type="button"
                                onClick={() => {
                                    if (installed && !autoDetected) clearClipperExtensionConfirmed();
                                    else markClipperExtensionConfirmed();
                                }}
                                style={{
                                    flexShrink: 0,
                                    padding: "4px 10px",
                                    borderRadius: 999,
                                    border: "1px solid rgba(255,255,255,0.18)",
                                    background: installed ? "rgba(34,197,94,0.16)" : "rgba(255,255,255,0.08)",
                                    color: installed ? "#86efac" : "#ffffff",
                                    fontSize: 11.5,
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    whiteSpace: "nowrap",
                                }}
                            >
                                {installed ? (autoDetected ? "✓ 运行中" : "已确认安装（点击重置）") : "我已在浏览器安装 ✓"}
                            </button>
                        </div>

                        <ol style={{ margin: "12px 0 0", paddingLeft: 18, fontSize: 12, lineHeight: 1.75, color: "rgba(255,255,255,0.75)" }}>
                            <li>
                                解压刚刚下载的 <code style={{ color: "#ffffff" }}>yingce-clipper-extension.zip</code>
                            </li>
                            <li style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                <span>浏览器地址栏打开</span>
                                <code style={{ padding: "1px 6px", borderRadius: 5, background: "rgba(255,255,255,0.1)", color: "#ffffff" }}>chrome://extensions/</code>
                                <button
                                    type="button"
                                    onClick={handleCopyChromeUrl}
                                    style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 4,
                                        padding: "1px 8px",
                                        borderRadius: 6,
                                        border: "1px solid rgba(255,255,255,0.18)",
                                        background: "rgba(255,255,255,0.06)",
                                        color: "#ffffff",
                                        fontSize: 11,
                                        cursor: "pointer",
                                    }}
                                >
                                    <ClipboardCopy size={11} /> {copiedExtUrl ? "已复制" : "复制地址"}
                                </button>
                                <span>
                                    ，开启右上角<strong>「开发者模式」</strong>
                                </span>
                            </li>
                            <li>
                                点击<strong>「加载已解压的扩展程序」</strong>，选择解压后的文件夹即可生效
                            </li>
                        </ol>
                    </div>

                    <div style={{ padding: 12, borderRadius: 12, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)" }}>
                        <div style={{ fontSize: 12.5, fontWeight: 600, color: "#f4f4f5", marginBottom: 6, display: "inline-flex", alignItems: "center", gap: 6 }}>
                            <Globe size={14} /> 免装插件 · 现在就能直接这样抓图
                        </div>
                        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.65, color: "rgba(255,255,255,0.68)" }}>
                            <li>
                                在上方输入框直接粘贴<strong>网页链接</strong>或<strong>单张图片直链（.jpg / .png / .webp）</strong>点「抓取」
                            </li>
                            <li>
                                右键复制任意网页图片后，在画布或剪藏栏按 <strong>⌘V</strong> 或点「剪贴板」直接收录进参考素材
                            </li>
                        </ul>
                        {onPasteClipboard ? (
                            <button
                                type="button"
                                onClick={() => {
                                    onPasteClipboard();
                                    onClose();
                                }}
                                style={{
                                    marginTop: 8,
                                    height: 30,
                                    padding: "0 12px",
                                    borderRadius: 8,
                                    border: "1px solid rgba(255,255,255,0.16)",
                                    background: "rgba(255,255,255,0.08)",
                                    color: "#ffffff",
                                    fontSize: 12,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 6,
                                    cursor: "pointer",
                                }}
                            >
                                <ImagePlus size={13} /> 立即读取剪贴板图片
                            </button>
                        ) : null}
                    </div>

                    <details style={{ fontSize: 12, color: "rgba(255,255,255,0.6)" }}>
                        <summary style={{ cursor: "pointer", userSelect: "none" }}>备用方式：拖动书签栏快捷工具（仅支持部分开放网页）</summary>
                        <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 10 }}>
                            <a
                                href={buildClipperBookmarkletHref()}
                                onClick={(e) => e.preventDefault()}
                                style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 6,
                                    padding: "5px 12px",
                                    borderRadius: 999,
                                    background: "#2563eb",
                                    color: "#fff",
                                    fontWeight: 600,
                                    textDecoration: "none",
                                }}
                            >
                                <Scissors size={12} /> 采集到影策画板
                            </a>
                            <span>按 ⌘⇧B 显示书签栏后将蓝色按钮拖入书签栏即可</span>
                        </div>
                    </details>
                </div>
            </div>
        </div>
    );
}
