import { useEffect, useRef, useState } from "react";
import { Button, Input, InputNumber, Select, Space } from "antd";
import { saveAs } from "file-saver";
import { zipSync } from "fflate";
import { CraftAiAssistant } from "./CraftAiAssistant";
import { escapeCraftHTML, parseCraftAgentJSON } from "./craft-storage";
import type { CraftEditorProps } from "./craft-types";

type Element = { id: string; kind: "text" | "rect" | "ellipse" | "image"; x: number; y: number; width: number; height: number; text: string; color: string; fontSize: number; src?: string };
type Slide = { id: string; background: string; elements: Element[] };
export type CraftPptData = { slides: Slide[] };
const freshSlide = (): Slide => ({ id: crypto.randomUUID(), background: "#ffffff", elements: [] });
export function parseCraftPptData(value: unknown): CraftPptData {
    if (!value || typeof value !== "object" || !("slides" in value) || !Array.isArray(value.slides) || !value.slides.length || value.slides.length > 100) throw new Error("PPT 工程需要 1–100 页幻灯片。");
    for (const slide of value.slides) {
        if (!slide || typeof slide.id !== "string" || typeof slide.background !== "string" || !/^#[0-9a-f]{6}$/i.test(slide.background) || !Array.isArray(slide.elements) || slide.elements.length > 200) throw new Error("幻灯片结构无效。");
        for (const element of slide.elements)
            if (
                !element ||
                typeof element.id !== "string" ||
                !["text", "rect", "ellipse", "image"].includes(element.kind) ||
                !["x", "y", "width", "height", "fontSize"].every((key) => typeof element[key] === "number" && Number.isFinite(element[key])) ||
                element.x < 0 ||
                element.x > 100 ||
                element.y < 0 ||
                element.y > 100 ||
                element.width <= 0 ||
                element.width > 100 ||
                element.height <= 0 ||
                element.height > 100 ||
                element.fontSize < 1 ||
                element.fontSize > 300 ||
                typeof element.text !== "string" ||
                typeof element.color !== "string" ||
                !/^#[0-9a-f]{6}$/i.test(element.color) ||
                (element.kind === "image" && (typeof element.src !== "string" || !/^data:image\/(png|jpeg|webp|gif);base64,/i.test(element.src)))
            )
                throw new Error("幻灯片元素字段无效。");
    }
    return value as CraftPptData;
}
function readImage(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("图片读取失败。"));
        reader.readAsDataURL(file);
    });
}
async function renderSlide(slide: Slide) {
    const canvas = document.createElement("canvas");
    canvas.width = 1920;
    canvas.height = 1080;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("浏览器无法创建导出画布。");
    ctx.fillStyle = slide.background;
    ctx.fillRect(0, 0, 1920, 1080);
    for (const item of slide.elements) {
        const x = item.x * 19.2,
            y = item.y * 10.8,
            width = item.width * 19.2,
            height = item.height * 10.8;
        ctx.fillStyle = item.color;
        if (item.kind === "rect") ctx.fillRect(x, y, width, height);
        if (item.kind === "ellipse") {
            ctx.beginPath();
            ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
            ctx.fill();
        }
        if (item.kind === "text") {
            ctx.save();
            ctx.beginPath();
            ctx.rect(x, y, width, height);
            ctx.clip();
            ctx.font = `${item.fontSize}px sans-serif`;
            ctx.textBaseline = "top";
            let lineY = y;
            for (const paragraph of item.text.split("\n")) {
                let line = "";
                for (const char of paragraph) {
                    if (ctx.measureText(line + char).width > width && line) {
                        ctx.fillText(line, x, lineY);
                        lineY += item.fontSize * 1.35;
                        line = "";
                    }
                    line += char;
                }
                ctx.fillText(line, x, lineY);
                lineY += item.fontSize * 1.35;
            }
            ctx.restore();
        }
        if (item.kind === "image" && item.src) {
            const image = new Image();
            image.src = item.src;
            await image.decode();
            ctx.drawImage(image, x, y, width, height);
        }
    }
    return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("幻灯片导出失败。"))), "image/png"));
}
function slideHTML(slide: Slide) {
    return `<section style="background:${slide.background}">${slide.elements
        .map((item) => {
            const style = `position:absolute;left:${item.x}%;top:${item.y}%;width:${item.width}%;height:${item.height}%;color:${item.color};font-size:${item.fontSize / 19.2}vw;white-space:pre-wrap;overflow:hidden;${item.kind === "rect" || item.kind === "ellipse" ? `background:${item.color};${item.kind === "ellipse" ? "border-radius:50%;" : ""}` : ""}`;
            return item.kind === "image" ? `<img alt="" src="${escapeCraftHTML(item.src || "")}" style="${style};object-fit:fill">` : `<div style="${style}">${item.kind === "text" ? escapeCraftHTML(item.text) : ""}</div>`;
        })
        .join("")}</section>`;
}
export function CraftPpt({ data, onChange, file, registerExporter, onError }: CraftEditorProps) {
    const [document, setDocument] = useState<CraftPptData>(() => (data ? parseCraftPptData(data) : { slides: [freshSlide()] }));
    const [page, setPage] = useState(0),
        [selected, setSelected] = useState("");
    const canvas = useRef<HTMLDivElement>(null);
    const imageInput = useRef<HTMLInputElement>(null);
    const drag = useRef<{ id: string; clientX: number; clientY: number; x: number; y: number } | null>(null);
    const slide = document.slides[page],
        element = slide.elements.find((item) => item.id === selected);
    const change = (next: CraftPptData) => {
        setDocument(next);
        onChange(next);
    };
    const changeSlide = (next: Slide) => change({ slides: document.slides.map((item, index) => (index === page ? next : item)) });
    const changeElement = (patch: Partial<Element>) => changeSlide({ ...slide, elements: slide.elements.map((item) => (item.id === selected ? { ...item, ...patch } : item)) });
    function add(kind: Element["kind"], src?: string) {
        const item: Element = { id: crypto.randomUUID(), kind, x: 10, y: 10, width: kind === "text" ? 75 : 25, height: kind === "text" ? 25 : 40, text: kind === "text" ? "输入文字" : "", color: "#223346", fontSize: 48, src };
        changeSlide({ ...slide, elements: [...slide.elements, item] });
        setSelected(item.id);
    }
    useEffect(() => {
        if (!file) return;
        if (!file.file.type.startsWith("image/")) {
            onError("幻灯片可打开图片或 Craft JSON 工程。");
            return;
        }
        void readImage(file.file)
            .then((src) => add("image", src))
            .catch((error: Error) => onError(error.message));
    }, [file]); // File requests are one-shot imports.
    useEffect(() => {
        registerExporter([
            {
                label: "PNG 组图 ZIP",
                run: async () => {
                    const entries: Record<string, Uint8Array> = {};
                    for (let index = 0; index < document.slides.length; index++) entries[`slide-${String(index + 1).padStart(2, "0")}.png`] = new Uint8Array(await (await renderSlide(document.slides[index])).arrayBuffer());
                    saveAs(new Blob([zipSync(entries) as Uint8Array<ArrayBuffer>], { type: "application/zip" }), "演示稿图片.zip");
                },
            },
            {
                label: "HTML 演示稿",
                run: () =>
                    saveAs(
                        new Blob(
                            [
                                `<!doctype html><html lang="zh"><meta charset="utf-8"><title>影策演示稿</title><style>body{margin:0;background:#111}section{position:relative;width:100vw;height:56.25vw;overflow:hidden;scroll-snap-align:start}html{scroll-snap-type:y mandatory}</style>${document.slides.map(slideHTML).join("")}<script>addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key==='ArrowDown')scrollBy(0,innerWidth*9/16);if(e.key==='ArrowLeft'||e.key==='ArrowUp')scrollBy(0,-innerWidth*9/16)})</script></html>`,
                            ],
                            { type: "text/html" },
                        ),
                        "演示稿.html",
                    ),
            },
        ]);
    }, [document, registerExporter]);
    return (
        <div className="craft-editor craft-ppt">
            <aside className="craft-pages">
                <Button
                    onClick={() => {
                        change({ slides: [...document.slides, freshSlide()] });
                        setPage(document.slides.length);
                        setSelected("");
                    }}
                >
                    添加页面
                </Button>
                {document.slides.map((item, index) => (
                    <button
                        key={item.id}
                        className={page === index ? "is-active" : ""}
                        onClick={() => {
                            setPage(index);
                            setSelected("");
                        }}
                    >
                        <span className="craft-slide-thumb" style={{ background: item.background }}>
                            {item.elements
                                .filter((value) => value.kind === "text")
                                .map((value) => value.text)
                                .join(" · ") || "空白页"}
                        </span>
                        第 {index + 1} 页
                    </button>
                ))}
                <Space wrap>
                    <Button
                        size="small"
                        onClick={() => {
                            const copy = structuredClone(slide);
                            copy.id = crypto.randomUUID();
                            copy.elements.forEach((item) => (item.id = crypto.randomUUID()));
                            change({ slides: [...document.slides.slice(0, page + 1), copy, ...document.slides.slice(page + 1)] });
                            setPage(page + 1);
                        }}
                    >
                        复制
                    </Button>
                    <Button
                        size="small"
                        disabled={page === 0}
                        onClick={() => {
                            const slides = [...document.slides];
                            [slides[page - 1], slides[page]] = [slides[page], slides[page - 1]];
                            change({ slides });
                            setPage(page - 1);
                        }}
                    >
                        上移
                    </Button>
                    <Button
                        size="small"
                        disabled={document.slides.length < 2}
                        onClick={() => {
                            change({ slides: document.slides.filter((_, index) => index !== page) });
                            setPage(Math.max(0, page - 1));
                        }}
                    >
                        删除页
                    </Button>
                </Space>
            </aside>
            <div className="craft-ppt-main">
                <div className="craft-toolbar">
                    <Button onClick={() => add("text")}>文字</Button>
                    <Button onClick={() => add("rect")}>矩形</Button>
                    <Button onClick={() => add("ellipse")}>圆形</Button>
                    <Button onClick={() => imageInput.current?.click()}>图片</Button>
                    <label>
                        背景 <input type="color" value={slide.background} onChange={(event) => changeSlide({ ...slide, background: event.target.value })} />
                    </label>
                    <input
                        ref={imageInput}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        hidden
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file)
                                void readImage(file)
                                    .then((src) => add("image", src))
                                    .catch((error: Error) => onError(error.message));
                            event.target.value = "";
                        }}
                    />
                </div>
                <div className="craft-slide-stage">
                    <div
                        className="craft-slide"
                        ref={canvas}
                        style={{ background: slide.background }}
                        onPointerDown={(event) => {
                            if (event.target === event.currentTarget) setSelected("");
                        }}
                        onPointerMove={(event) => {
                            const current = drag.current,
                                box = canvas.current?.getBoundingClientRect();
                            if (!current || !box) return;
                            changeSlide({
                                ...slide,
                                elements: slide.elements.map((item) =>
                                    item.id === current.id
                                        ? {
                                              ...item,
                                              x: Math.max(0, Math.min(100 - item.width, current.x + ((event.clientX - current.clientX) / box.width) * 100)),
                                              y: Math.max(0, Math.min(100 - item.height, current.y + ((event.clientY - current.clientY) / box.height) * 100)),
                                          }
                                        : item,
                                ),
                            });
                        }}
                        onPointerUp={() => (drag.current = null)}
                        onPointerCancel={() => (drag.current = null)}
                    >
                        {slide.elements.map((item) => (
                            <div
                                key={item.id}
                                className={`craft-slide-element ${item.id === selected ? "is-selected" : ""}`}
                                onPointerDown={(event) => {
                                    event.stopPropagation();
                                    setSelected(item.id);
                                    drag.current = { id: item.id, clientX: event.clientX, clientY: event.clientY, x: item.x, y: item.y };
                                    event.currentTarget.setPointerCapture(event.pointerId);
                                }}
                                style={{
                                    left: `${item.x}%`,
                                    top: `${item.y}%`,
                                    width: `${item.width}%`,
                                    height: `${item.height}%`,
                                    color: item.color,
                                    fontSize: `${item.fontSize / 19.2}cqw`,
                                    background: item.kind === "rect" || item.kind === "ellipse" ? item.color : undefined,
                                    borderRadius: item.kind === "ellipse" ? "50%" : undefined,
                                }}
                            >
                                {item.kind === "image" ? <img src={item.src} alt="幻灯片图片" draggable={false} /> : item.kind === "text" ? item.text : null}
                            </div>
                        ))}
                    </div>
                </div>
                {element && (
                    <div className="craft-properties">
                        <Input.TextArea value={element.text} onChange={(event) => changeElement({ text: event.target.value })} rows={2} disabled={element.kind !== "text"} />
                        <Space wrap>
                            {(["x", "y", "width", "height"] as const).map((key) => (
                                <label key={key}>
                                    {{ x: "X", y: "Y", width: "宽", height: "高" }[key]} %{" "}
                                    <InputNumber size="small" min={key === "width" || key === "height" ? 1 : 0} max={100} value={element[key]} onChange={(value) => value !== null && changeElement({ [key]: value })} />
                                </label>
                            ))}
                            <label>
                                字号 <InputNumber min={1} max={300} value={element.fontSize} onChange={(value) => value && changeElement({ fontSize: value })} />
                            </label>
                            <input aria-label="元素颜色" type="color" value={element.color} onChange={(event) => changeElement({ color: event.target.value })} />
                            <Button onClick={() => changeSlide({ ...slide, elements: slide.elements.filter((item) => item.id !== selected) })}>删除元素</Button>
                        </Space>
                    </div>
                )}
            </div>
            <CraftAiAssistant
                title="小影 · PPT"
                instruction={'请按用户主题生成 PPT。只返回 JSON：{"slides":[{"title":"标题","body":"正文，换行分段"}]}。1–30 页，不要 Markdown 围栏。'}
                context={JSON.stringify(document.slides.map((item) => item.elements.filter((value) => value.kind === "text").map((value) => value.text)))}
                onApply={(text) => {
                    const value = parseCraftAgentJSON(text) as { slides?: { title: string; body: string }[] };
                    if (!Array.isArray(value.slides) || !value.slides.length || value.slides.length > 30 || value.slides.some((item) => !item || typeof item.title !== "string" || typeof item.body !== "string"))
                        throw new Error("PPT 返回结构不正确，原工程已保留。");
                    change({
                        slides: value.slides.map((item) => ({
                            ...freshSlide(),
                            elements: [
                                { id: crypto.randomUUID(), kind: "text", x: 8, y: 10, width: 84, height: 20, text: item.title, color: "#172432", fontSize: 70 },
                                { id: crypto.randomUUID(), kind: "text", x: 8, y: 34, width: 84, height: 58, text: item.body, color: "#35495c", fontSize: 42 },
                            ],
                        })),
                    });
                    setPage(0);
                    setSelected("");
                }}
            />
        </div>
    );
}
