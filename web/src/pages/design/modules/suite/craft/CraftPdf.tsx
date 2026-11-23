import { useEffect, useRef, useState } from "react";
import { Alert, Button, Input, InputNumber, Select, Space } from "antd";
import { saveAs } from "file-saver";
import { strToU8, zipSync } from "fflate";
import { listProjectAssets, listProjects, type ProjectAsset, type ProjectSummary } from "@/services/api/projects";
import { getResourceBlob } from "@/services/api/resources";
import { CraftAiAssistant } from "./CraftAiAssistant";
import { craftError } from "./craft-storage";
import { extractCraftPdfText } from "./craft-pdf-text";
import type { CraftEditorProps } from "./craft-types";

type Annotation = { id: string; page: number; kind: "highlight" | "text" | "pen"; color: string; points: [number, number][]; text: string };
export type CraftPdfData = { name: string; source: Blob | null; text: string; textVerified: boolean; notes: string; annotations: Annotation[] };
export function parseCraftPdfData(value: unknown): CraftPdfData {
    if (!value || typeof value !== "object") throw new Error("PDF 工程格式无效。");
    const data = value as CraftPdfData;
    if (
        typeof data.name !== "string" ||
        !(data.source === null || data.source instanceof Blob) ||
        typeof data.text !== "string" ||
        typeof data.notes !== "string" ||
        typeof data.textVerified !== "boolean" ||
        !Array.isArray(data.annotations) ||
        data.annotations.some(
            (note) =>
                !note ||
                typeof note.id !== "string" ||
                !Number.isSafeInteger(note.page) ||
                note.page < 1 ||
                !["highlight", "text", "pen"].includes(note.kind) ||
                typeof note.text !== "string" ||
                !/^#[\da-f]{6}$/i.test(note.color) ||
                !Array.isArray(note.points) ||
                !note.points.length ||
                note.points.some((point) => !Array.isArray(point) || point.length !== 2 || point.some((number) => !Number.isFinite(number) || number < 0 || number > 100)),
        )
    )
        throw new Error("PDF 源文件或批注字段无效。");
    return data;
}
export function CraftPdf({ data, onChange, file, registerExporter, onError }: CraftEditorProps) {
    const [document, setDocument] = useState<CraftPdfData>(() => (data ? parseCraftPdfData(data) : { name: "", source: null, text: "", textVerified: false, notes: "", annotations: [] }));
    const [url, setUrl] = useState("");
    const [page, setPage] = useState(1),
        [tool, setTool] = useState<"read" | Annotation["kind"]>("read"),
        [color, setColor] = useState("#f3c74c"),
        [text, setText] = useState("批注文字");
    const [assetOpen, setAssetOpen] = useState(false),
        [projects, setProjects] = useState<ProjectSummary[]>([]),
        [assets, setAssets] = useState<ProjectAsset[]>([]);
    const viewport = useRef<HTMLDivElement>(null),
        input = useRef<HTMLInputElement>(null),
        pending = useRef<Annotation | null>(null);
    const [drawing, setDrawing] = useState<Annotation | null>(null);
    const change = (next: CraftPdfData) => {
        setDocument(next);
        onChange(next);
    };
    const state = useRef(document);
    state.current = document;
    const apply = useRef(change);
    apply.current = change;
    async function importPdf(blob: Blob, name: string) {
        const buffer = await blob.arrayBuffer();
        if (!String.fromCharCode(...new Uint8Array(buffer).subarray(0, 5)).startsWith("%PDF-")) throw new Error("请选择有效的 PDF 文件。");
        const next: CraftPdfData = { name, source: blob, text: "", textVerified: false, notes: "", annotations: [] };
        try {
            const result = extractCraftPdfText(buffer);
            next.text = result.text;
            if (result.warnings.length) onError(result.warnings.join("；"));
        } catch (error) {
            onError(craftError(error));
        }
        apply.current(next);
        setPage(1);
        setTool("read");
    }
    useEffect(() => {
        if (!document.source) {
            setUrl("");
            return;
        }
        const value = URL.createObjectURL(document.source);
        setUrl(value);
        return () => URL.revokeObjectURL(value);
    }, [document.source]);
    useEffect(() => {
        if (!file) return;
        void importPdf(file.file, file.file.name).catch((error) => onError(craftError(error)));
    }, [file]);
    async function snapshot() {
        if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("当前浏览器不支持标签页快照。可导出源 PDF 与批注工程包。");
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "browser" }, audio: false, preferCurrentTab: true } as DisplayMediaStreamOptions);
        const video = window.document.createElement("video");
        try {
            const surface = stream.getVideoTracks()[0]?.getSettings().displaySurface;
            if (surface && surface !== "browser") throw new Error("请在共享选择器中选择当前标签页，以正确截取 PDF 预览。");
            video.srcObject = stream;
            video.muted = true;
            await video.play();
            await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
            const box = viewport.current?.getBoundingClientRect();
            if (!box) throw new Error("PDF 预览不可见。");
            const canvas = window.document.createElement("canvas"),
                scaleX = video.videoWidth / innerWidth,
                scaleY = video.videoHeight / innerHeight;
            const x = Math.max(0, box.left),
                y = Math.max(0, box.top),
                width = Math.min(innerWidth, box.right) - x,
                height = Math.min(innerHeight, box.bottom) - y;
            if (width <= 0 || height <= 0) throw new Error("请先将 PDF 预览滚动到屏幕可见区域。");
            canvas.width = Math.round(width * scaleX);
            canvas.height = Math.round(height * scaleY);
            const context = canvas.getContext("2d");
            if (!context) throw new Error("浏览器无法创建快照画布。");
            context.drawImage(video, x * scaleX, y * scaleY, width * scaleX, height * scaleY, 0, 0, canvas.width, canvas.height);
            const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("快照编码失败。"))), "image/png"));
            saveAs(blob, `PDF-第${page}页批注快照.png`);
        } finally {
            stream.getTracks().forEach((track) => track.stop());
            video.srcObject = null;
        }
    }
    useEffect(() => {
        registerExporter([
            {
                label: "源 PDF + 批注 + 摘要 ZIP",
                run: async () => {
                    const data = state.current;
                    if (!data.source) throw new Error("请先打开 PDF。");
                    const annotations = JSON.stringify({ version: 1, coordinateSpace: "percent-of-visible-page", annotations: data.annotations }, null, 2);
                    const files: Record<string, Uint8Array> = {
                        "source.pdf": new Uint8Array(await data.source.arrayBuffer()),
                        "annotations.json": strToU8(annotations),
                        "summary.md": strToU8(data.notes || "尚未生成摘要。"),
                        "extracted-text.txt": strToU8(data.text),
                        "README.txt": strToU8("source.pdf 为完整原始文件。annotations.json 为按页保存的独立批注；通过影策 Craft JSON 工程可继续编辑。批注快照可在 PDF 预览页选择当前标签页后导出。"),
                    };
                    saveAs(new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: "application/zip" }), "PDF批注工程.zip");
                },
            },
            { label: "带批注快照 PNG（选择当前标签页）", run: snapshot },
            {
                label: "摘要 Markdown",
                run: () => {
                    if (!state.current.notes.trim()) throw new Error("请先生成或填写摘要。");
                    saveAs(new Blob([state.current.notes], { type: "text/markdown;charset=utf-8" }), "PDF摘要.md");
                },
            },
        ]);
    }, [page, registerExporter]);
    const visibleAnnotations = [...document.annotations.filter((note) => note.page === page), ...(drawing ? [drawing] : [])];
    const point = (event: React.PointerEvent<SVGSVGElement>): [number, number] => {
        const box = event.currentTarget.getBoundingClientRect();
        return [Math.max(0, Math.min(100, ((event.clientX - box.left) / box.width) * 100)), Math.max(0, Math.min(100, ((event.clientY - box.top) / box.height) * 100))];
    };
    return (
        <div className="craft-editor craft-pdf">
            <main>
                <div className="craft-toolbar">
                    <Button onClick={() => input.current?.click()}>打开 PDF</Button>
                    <Button
                        onClick={() => {
                            setAssetOpen(!assetOpen);
                            if (!assetOpen)
                                void listProjects()
                                    .then((result) => setProjects(result.projects))
                                    .catch((error) => onError(craftError(error)));
                        }}
                    >
                        从项目资产库选
                    </Button>
                    <Select
                        aria-label="批注工具"
                        value={tool}
                        onChange={setTool}
                        options={[
                            { value: "read", label: "阅读" },
                            { value: "highlight", label: "高亮" },
                            { value: "text", label: "文字" },
                            { value: "pen", label: "画笔" },
                        ]}
                        classNames={{ popup: { root: "mona-dark-select-popup" } }}
                    />
                    <input type="color" aria-label="批注颜色" value={color} onChange={(event) => setColor(event.target.value)} />
                    <label>
                        第 <InputNumber min={1} max={10000} value={page} onChange={(value) => value && setPage(value)} /> 页
                    </label>
                    <Button
                        disabled={!document.annotations.some((note) => note.page === page)}
                        onClick={() => {
                            const index = document.annotations.findLastIndex((note) => note.page === page);
                            change({ ...document, annotations: document.annotations.filter((_, noteIndex) => noteIndex !== index) });
                        }}
                    >
                        撤销批注
                    </Button>
                    <input
                        ref={input}
                        type="file"
                        accept="application/pdf,.pdf"
                        hidden
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void importPdf(file, file.name).catch((error) => onError(craftError(error)));
                            event.target.value = "";
                        }}
                    />
                </div>
                {tool === "text" && <Input aria-label="批注文字内容" value={text} onChange={(event) => setText(event.target.value)} />}
                {assetOpen && (
                    <section className="craft-pdf-assets">
                        <Select
                            placeholder="选择项目资产库"
                            onChange={(id: string) => {
                                setAssets([]);
                                void listProjectAssets(id)
                                    .then((result) => setAssets(result.assets.filter((asset) => asset.storageKey)))
                                    .catch((error) => onError(craftError(error)));
                            }}
                            options={projects.map((item) => ({ value: item.project.id, label: item.project.name }))}
                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                        />
                        <p>选择 PDF 文件资产；下载后会校验文件头。</p>
                        <Space wrap>
                            {assets
                                .filter((asset) => ["file", "pdf", "document"].includes(asset.mediaType) || /\.pdf$/i.test(asset.title))
                                .map((asset) => (
                                    <Button
                                        key={asset.id}
                                        onClick={() =>
                                            void getResourceBlob(asset.storageKey!)
                                                .then((blob) => {
                                                    if (!blob) throw new Error("源文件不可用。");
                                                    return importPdf(blob, asset.title);
                                                })
                                                .then(() => setAssetOpen(false))
                                                .catch((error) => onError(craftError(error)))
                                        }
                                    >
                                        {asset.title}
                                    </Button>
                                ))}
                        </Space>
                        {assets.length > 0 && !assets.some((asset) => ["file", "pdf", "document"].includes(asset.mediaType) || /\.pdf$/i.test(asset.title)) && <p>当前项目没有 PDF 文件资产，可从本机打开。</p>}
                    </section>
                )}
                <p className="craft-footnote">{document.name || "选择 PDF 后开始阅读"} · 用上方页码切页后添加批注；高亮与画笔保存为独立图层，源 PDF 保持完整。快照导出时请选择当前标签页。</p>
                <div className="craft-pdf-viewport" ref={viewport}>
                    {url ? (
                        <>
                            <iframe title="PDF 原文预览" src={`${url}#page=${page}&view=Fit&toolbar=0&navpanes=0`} key={`${url}:${page}`} />
                            <svg
                                viewBox="0 0 100 100"
                                preserveAspectRatio="none"
                                aria-label={`第${page}页批注层`}
                                style={{ pointerEvents: tool === "read" ? "none" : "auto" }}
                                onPointerDown={(event) => {
                                    if (tool === "read") return;
                                    const start = point(event);
                                    const annotation: Annotation = { id: crypto.randomUUID(), page, kind: tool, color, points: [start], text: tool === "text" ? text : "" };
                                    if (tool === "text") {
                                        change({ ...document, annotations: [...document.annotations, annotation] });
                                        return;
                                    }
                                    pending.current = annotation;
                                    setDrawing(annotation);
                                    event.currentTarget.setPointerCapture(event.pointerId);
                                }}
                                onPointerMove={(event) => {
                                    const annotation = pending.current;
                                    if (!annotation) return;
                                    const next = { ...annotation, points: annotation.kind === "highlight" ? [annotation.points[0], point(event)] : [...annotation.points, point(event)] };
                                    pending.current = next;
                                    setDrawing(next);
                                }}
                                onPointerUp={() => {
                                    if (pending.current) change({ ...document, annotations: [...document.annotations, pending.current] });
                                    pending.current = null;
                                    setDrawing(null);
                                }}
                                onPointerCancel={() => {
                                    pending.current = null;
                                    setDrawing(null);
                                }}
                            >
                                {visibleAnnotations.map((note) => {
                                    const start = note.points[0],
                                        end = note.points.at(-1)!;
                                    if (note.kind === "highlight")
                                        return (
                                            <rect
                                                key={note.id}
                                                x={Math.min(start[0], end[0])}
                                                y={Math.min(start[1], end[1])}
                                                width={Math.max(1, Math.abs(end[0] - start[0]))}
                                                height={Math.max(1, Math.abs(end[1] - start[1]))}
                                                fill={note.color}
                                                opacity={0.32}
                                            />
                                        );
                                    if (note.kind === "text")
                                        return (
                                            <text key={note.id} x={start[0]} y={start[1]} fill={note.color} fontSize={2.4}>
                                                {note.text}
                                            </text>
                                        );
                                    return <polyline key={note.id} points={note.points.map((point) => point.join(",")).join(" ")} fill="none" stroke={note.color} strokeWidth={0.35} strokeLinecap="round" strokeLinejoin="round" />;
                                })}
                            </svg>
                        </>
                    ) : (
                        <div className="craft-empty">打开本地 PDF，或选择已有项目文件资产。</div>
                    )}
                </div>
            </main>
            <aside className="craft-pdf-notes">
                <h3>全文与问答依据</h3>
                <Alert
                    type={document.textVerified ? "success" : "info"}
                    title={document.textVerified ? `已核对正文 · ${document.text.length} 字` : `已提取 ${document.text.length} 字，请核对或补全`}
                    description="文本层抽取可能受扫描件、复杂字库影响；小影只读取下面实际文本。确认全文后可生成全文摘要。"
                />
                <Input.TextArea
                    aria-label="PDF 完整正文"
                    rows={6}
                    placeholder="打开 PDF 后会提取文本；扫描件可在这里粘贴或补全正文，供小影问答使用。"
                    value={document.text}
                    onChange={(event) => change({ ...document, text: event.target.value, textVerified: false })}
                />
                <Button disabled={!document.text.trim()} onClick={() => change({ ...document, textVerified: true })}>
                    已核对 / 补全全文
                </Button>
                {document.text.trim() && (
                    <CraftAiAssistant
                        title="小影 · PDF 总结问答"
                        instruction={`请以提供的PDF正文为唯一依据回答用户问题或总结。${document.textVerified ? "用户已核对为完整正文，可做全文总结。" : "这是尚未核对的提取文本，必须在回答开头说明范围，仅总结提供的内容，不声称覆盖全文。"}不要推测缺失页面。返回Markdown正文。`}
                        context={document.text}
                        onApply={(notes) => change({ ...document, notes })}
                    />
                )}
                <h3>摘要与答复</h3>
                <Input.TextArea rows={5} aria-label="摘要与答复" placeholder="小影生成的摘要与答复将显示在这里，也可手动记录阅读要点。" value={document.notes} onChange={(event) => change({ ...document, notes: event.target.value })} />
            </aside>
        </div>
    );
}
