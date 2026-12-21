import { App, Button } from "antd";
import { Archive, Download, FileImage, FileText, Trash2 } from "lucide-react";
import { unzipSync, zipSync } from "fflate";
import mammoth from "mammoth";
import Papa from "papaparse";
import { useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, triggerBlobDownload } from "../tool-workspace-shell";

type Mode = "images" | "archive" | "docs";

type ImageQueueItem = { id: string; file: File; previewUrl: string; width: number; height: number };

export default function FileConverterTool() {
    const { message } = App.useApp();
    const [mode, setMode] = useState<Mode>("images");

    // 1. Image batch conversion
    const [imgQueue, setImgQueue] = useState<ImageQueueItem[]>([]);
    const [targetFormat, setTargetFormat] = useState<"image/png" | "image/jpeg" | "image/webp">("image/webp");
    const [quality, setQuality] = useState(0.9);
    const [maxEdge, setMaxEdge] = useState(0); // 0 = original
    const [converting, setConverting] = useState(false);

    // 2. Archive pack / unpack
    const [zipEntries, setZipEntries] = useState<Array<{ name: string; data: Uint8Array }>>([]);
    const [packFiles, setPackFiles] = useState<File[]>([]);

    // 3. Docs (DOCX / CSV / JSON)
    const [docOutput, setDocOutput] = useState<{ filename: string; text: string; ext: string } | null>(null);

    const handleAddImages = async (files: File[]) => {
        const added: ImageQueueItem[] = [];
        for (const file of files) {
            if (!file.type.startsWith("image/")) continue;
            try {
                const meta = await loadImageFromFile(file);
                added.push({ id: `${file.name}-${file.size}-${Math.random()}`, file, previewUrl: meta.url, width: meta.width, height: meta.height });
            } catch {
                // skip unreadable image
            }
        }
        setImgQueue((prev) => [...prev, ...added]);
    };

    const handleConvertImages = async () => {
        if (!imgQueue.length) return;
        setConverting(true);
        try {
            const ext = targetFormat === "image/jpeg" ? "jpg" : targetFormat === "image/webp" ? "webp" : "png";
            const zipMap: Record<string, Uint8Array> = {};
            let lastSingle: { blob: Blob; name: string } | null = null;

            for (const item of imgQueue) {
                const { img, url } = await loadImageFromFile(item.file);
                try {
                    const scale = maxEdge > 0 ? Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight)) : 1;
                    const c = document.createElement("canvas");
                    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
                    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
                    const ctx = c.getContext("2d");
                    if (!ctx) continue;
                    if (targetFormat === "image/jpeg") {
                        ctx.fillStyle = "#ffffff";
                        ctx.fillRect(0, 0, c.width, c.height);
                    }
                    ctx.drawImage(img, 0, 0, c.width, c.height);
                    const blob = await canvasToBlob(c, targetFormat, quality);
                    const outName = `${item.file.name.replace(/\.[^/.]+$/, "")}.${ext}`;
                    lastSingle = { blob, name: outName };
                    zipMap[outName] = new Uint8Array(await blob.arrayBuffer());
                } finally {
                    URL.revokeObjectURL(url);
                }
            }

            if (imgQueue.length === 1 && lastSingle) {
                triggerBlobDownload(lastSingle.blob, lastSingle.name);
                message.success(`已转换并下载 ${lastSingle.name}`);
            } else {
                const zipped = zipSync(zipMap, { level: 6 });
                triggerBlobDownload(new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }), `converted-images-${ext}.zip`);
                message.success(`已批量转换 ${imgQueue.length} 张图片并打包 ZIP`);
            }
        } catch (err) {
            message.error(err instanceof Error ? err.message : "转换失败");
        } finally {
            setConverting(false);
        }
    };

    const handleUnzip = async (files: File[]) => {
        const file = files[0];
        if (!file) return;
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const entries = unzipSync(bytes);
            const list = Object.entries(entries)
                .filter(([name, data]) => !name.endsWith("/") && data.length > 0)
                .map(([name, data]) => ({ name, data }));
            setZipEntries(list);
            message.success(`已解压 ${list.length} 个文件`);
        } catch {
            message.error("无法解压该文件，请确认是标准 ZIP 压缩包");
        }
    };

    const handlePackZip = async () => {
        if (!packFiles.length) return;
        const map: Record<string, Uint8Array> = {};
        for (const f of packFiles) {
            map[f.name] = new Uint8Array(await f.arrayBuffer());
        }
        const zipped = zipSync(map, { level: 6 });
        triggerBlobDownload(new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }), "archive-pack.zip");
        message.success(`已打包 ${packFiles.length} 个文件为 ZIP`);
    };

    const handleDocFile = async (files: File[]) => {
        const file = files[0];
        if (!file) return;
        const lower = file.name.toLowerCase();
        try {
            if (lower.endsWith(".docx")) {
                const res = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
                setDocOutput({ filename: file.name.replace(/\.docx$/i, ".txt"), text: res.value, ext: "txt" });
                message.success("已提取 DOCX 纯文本");
            } else if (lower.endsWith(".csv")) {
                const raw = await file.text();
                const parsed = Papa.parse(raw, { header: true, skipEmptyLines: true });
                setDocOutput({ filename: file.name.replace(/\.csv$/i, ".json"), text: JSON.stringify(parsed.data, null, 2), ext: "json" });
                message.success("已将 CSV 转为 JSON");
            } else if (lower.endsWith(".json")) {
                const raw = await file.text();
                const data = JSON.parse(raw);
                const csv = Papa.unparse(Array.isArray(data) ? data : [data]);
                setDocOutput({ filename: file.name.replace(/\.json$/i, ".csv"), text: csv, ext: "csv" });
                message.success("已将 JSON 转为 CSV");
            } else {
                const raw = await file.text();
                setDocOutput({ filename: `${file.name}.txt`, text: raw, ext: "txt" });
            }
        } catch (err) {
            message.error(err instanceof Error ? err.message : "文档转换失败");
        }
    };

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>转换任务类型</span>
                </div>
                <div className="tool-ws-choice-grid">
                    <button type="button" className={`tool-ws-choice-btn${mode === "images" ? " is-active" : ""}`} onClick={() => setMode("images")}>
                        图片批量
                    </button>
                    <button type="button" className={`tool-ws-choice-btn${mode === "archive" ? " is-active" : ""}`} onClick={() => setMode("archive")}>
                        ZIP 打包解压
                    </button>
                    <button type="button" className={`tool-ws-choice-btn${mode === "docs" ? " is-active" : ""}`} onClick={() => setMode("docs")}>
                        文档 / 表格
                    </button>
                </div>
            </div>

            {mode === "images" ? (
                <>
                    <div className="tool-ws-section">
                        <div className="tool-ws-section-label">
                            <span>目标格式</span>
                        </div>
                        <div className="tool-ws-choice-grid">
                            {(
                                [
                                    { label: "WebP", val: "image/webp" },
                                    { label: "PNG", val: "image/png" },
                                    { label: "JPG", val: "image/jpeg" },
                                ] as const
                            ).map((f) => (
                                <button key={f.val} type="button" className={`tool-ws-choice-btn${targetFormat === f.val ? " is-active" : ""}`} onClick={() => setTargetFormat(f.val)}>
                                    {f.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="tool-ws-section">
                        <div className="tool-ws-slider-row">
                            <div className="tool-ws-slider-head">
                                <span>压缩质量</span>
                                <span className="tool-ws-mono">{Math.round(quality * 100)}%</span>
                            </div>
                            <input type="range" className="tool-ws-range" min={0.4} max={1} step={0.05} value={quality} onChange={(e) => setQuality(Number(e.target.value))} />
                        </div>

                        <div className="tool-ws-section-label" style={{ marginTop: 8 }}>
                            <span>最大边长限制</span>
                        </div>
                        <div className="tool-ws-choice-grid">
                            {[
                                { label: "原尺寸", val: 0 },
                                { label: "2048px", val: 2048 },
                                { label: "1024px", val: 1024 },
                            ].map((opt) => (
                                <button key={opt.val} type="button" className={`tool-ws-choice-btn${maxEdge === opt.val ? " is-active" : ""}`} onClick={() => setMaxEdge(opt.val)}>
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <Button type="primary" block loading={converting} disabled={!imgQueue.length} icon={<Download className="size-4" />} onClick={() => void handleConvertImages()}>
                        {imgQueue.length > 1 ? `批量转换并打包 (${imgQueue.length})` : "立即转换并下载"}
                    </Button>
                </>
            ) : null}

            {mode === "archive" ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>本地 ZIP 工具</span>
                    </div>
                    <div className="tool-ws-section-hint">全程在浏览器内存中通过 fflate 压缩/解压，不上传任何隐私文件。</div>
                    <Button type="primary" block disabled={!packFiles.length} icon={<Archive className="size-4" />} onClick={() => void handlePackZip()}>
                        打包所选文件 ({packFiles.length})
                    </Button>
                </div>
            ) : null}

            {mode === "docs" ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>支持的本地文档互转</span>
                    </div>
                    <div className="tool-ws-section-hint">
                        • `.docx` → 纯文本 `.txt`
                        <br />• `.csv` → 结构化 `.json`
                        <br />• `.json` → 表格 `.csv`
                    </div>
                    {docOutput ? (
                        <Button type="primary" block icon={<Download className="size-4" />} onClick={() => triggerBlobDownload(new Blob([docOutput.text], { type: "text/plain;charset=utf-8" }), docOutput.filename)}>
                            下载 {docOutput.filename}
                        </Button>
                    ) : null}
                </div>
            ) : null}
        </>
    );

    const stage = (
        <div style={{ display: "flex", flexDirection: "column", gap: 16, width: "100%" }}>
            {mode === "images" ? (
                <>
                    <ToolUploadDropzone multiple accept="image/*" label="点击或拖入多张图片批量转换" hint="支持 PNG / JPG / WebP / BMP / GIF，多张自动打包 ZIP" onFiles={handleAddImages} />
                    {imgQueue.length > 0 ? (
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 12 }}>
                            {imgQueue.map((item) => (
                                <div key={item.id} style={{ background: "var(--user-surface)", border: "1px solid var(--user-border)", borderRadius: 10, padding: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                                    <img src={item.previewUrl} alt={item.file.name} style={{ width: "100%", height: 110, objectFit: "cover", borderRadius: 6 }} />
                                    <div style={{ fontSize: 12, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.file.name}</div>
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                        <span className="tool-ws-mono">
                                            {item.width}×{item.height}
                                        </span>
                                        <Button size="small" type="text" icon={<Trash2 className="size-3.5" />} onClick={() => setImgQueue((prev) => prev.filter((x) => x.id !== item.id))} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : null}
                </>
            ) : null}

            {mode === "archive" ? (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
                    <div style={{ background: "var(--user-surface)", border: "1px solid var(--user-border)", borderRadius: 12, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>在线解压 ZIP</div>
                        <ToolUploadDropzone accept=".zip,application/zip" label="拖入 .zip 压缩包浏览并提取文件" hint="本地解包，支持单独下载任意文件" onFiles={handleUnzip} />
                        {zipEntries.map((entry) => (
                            <div key={entry.name} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "6px 10px", background: "var(--user-surface-muted)", borderRadius: 8 }}>
                                <span style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entry.name}</span>
                                <Button size="small" icon={<Download className="size-3.5" />} onClick={() => triggerBlobDownload(new Blob([entry.data.buffer as ArrayBuffer]), entry.name.split("/").pop() || entry.name)}>
                                    提取
                                </Button>
                            </div>
                        ))}
                    </div>

                    <div style={{ background: "var(--user-surface)", border: "1px solid var(--user-border)", borderRadius: 12, padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>多文件打包 ZIP</div>
                        <ToolUploadDropzone multiple accept="*/*" label="拖入任意文件加入打包队列" hint="点击左侧按钮即可生成 ZIP 压缩包" onFiles={(files) => setPackFiles((prev) => [...prev, ...files])} />
                        {packFiles.map((f, idx) => (
                            <div key={`${f.name}-${idx}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 10px", background: "var(--user-surface-muted)", borderRadius: 8, fontSize: 12 }}>
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                    <FileImage className="size-3.5" /> {f.name}
                                </span>
                                <span className="tool-ws-mono">{(f.size / 1024).toFixed(1)} KB</span>
                            </div>
                        ))}
                    </div>
                </div>
            ) : null}

            {mode === "docs" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                    <ToolUploadDropzone accept=".docx,.csv,.json,.txt,.md" label="拖入 DOCX / CSV / JSON 文件" hint="自动识别并执行本地格式转换与预览" onFiles={handleDocFile} />
                    {docOutput ? (
                        <div style={{ background: "var(--user-surface)", border: "1px solid var(--user-border)", borderRadius: 12, padding: 16 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
                                <FileText className="size-4" />
                                <span>{docOutput.filename}</span>
                            </div>
                            <pre style={{ maxHeight: 420, overflow: "auto", margin: 0, padding: 12, borderRadius: 8, background: "var(--user-surface-muted)", fontSize: 12, fontFamily: "var(--font-mono)", whiteSpace: "pre-wrap" }}>
                                {docOutput.text.slice(0, 20000)}
                            </pre>
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );

    return <ToolWorkspaceShell title="文件转换" description="本地转换图片、文档与压缩包，批量处理与解压打包。" panel={panel} stage={stage} />;
}
