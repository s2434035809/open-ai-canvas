import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { Alert, Button, Dropdown, Input, Select } from "antd";
import { Trash2 } from "lucide-react";
import { saveAs } from "file-saver";
import { AppModal } from "@/components/ui/product/app-modal";
import { CraftPpt, parseCraftPptData } from "./CraftPpt";
import { CraftWord, parseCraftWordData } from "./CraftWord";
import { CraftExcel, parseCraftExcelData } from "./CraftExcel";
import { CraftPdf, parseCraftPdfData } from "./CraftPdf";
import { CraftCad, parseCraftCadData } from "./CraftCad";
import { CraftInDesign, parseCraftInDesignData } from "./CraftInDesign";
import { CraftAfterEffects, parseCraftAfterEffectsData } from "./CraftAfterEffects";
import { CraftFigma, CraftIllustrator, CraftPhotoshop, parseCraftFigmaData, parseCraftIllustratorData, parseCraftPhotoshopData } from "./CraftCanvasStudio";
import { CraftPremiere, parseCraftPremiereData } from "./CraftPremiere";
import { CraftAudition, parseCraftAuditionData } from "./CraftAudition";
import { craftRuntime, resolveCraftHost } from "./craft-host-registry";
import { craftError, decodeCraftJSON, newCraftProject, portableCraftJSON, type CraftDirectory, type CraftInlineWorkbenchTool, type CraftProject, type CraftWorkbenchTool } from "./craft-storage";
import type { CraftExporter } from "./craft-types";
import { useCraftProject } from "./use-craft-project";
import "./craft-studio.css";

const ColorStudio = lazy(() => import("../color/ColorStudio"));

const editors = {
    "craft-ppt": CraftPpt,
    "craft-word": CraftWord,
    "craft-excel": CraftExcel,
    "craft-pdf": CraftPdf,
    "craft-cad": CraftCad,
    "craft-indesign": CraftInDesign,
    "craft-after-effects": CraftAfterEffects,
    "craft-photoshop": CraftPhotoshop,
    "craft-figma": CraftFigma,
    "craft-illustrator": CraftIllustrator,
    "craft-premiere": CraftPremiere,
    "craft-audition": CraftAudition,
};
const validators = {
    "craft-ppt": parseCraftPptData,
    "craft-word": parseCraftWordData,
    "craft-excel": parseCraftExcelData,
    "craft-pdf": parseCraftPdfData,
    "craft-cad": parseCraftCadData,
    "craft-indesign": parseCraftInDesignData,
    "craft-after-effects": parseCraftAfterEffectsData,
    "craft-photoshop": parseCraftPhotoshopData,
    "craft-figma": parseCraftFigmaData,
    "craft-illustrator": parseCraftIllustratorData,
    "craft-premiere": parseCraftPremiereData,
    "craft-audition": parseCraftAuditionData,
};
const acceptFiles: Record<CraftWorkbenchTool, string> = {
    "craft-ppt": ".json,image/png,image/jpeg,image/webp,image/gif",
    "craft-word": ".json,.docx,.txt,.md,.html,.htm",
    "craft-excel": ".json,.csv,.tsv,.txt",
    "craft-pdf": ".json,.pdf,application/pdf",
    "craft-cad": ".json,.dxf,.svg",
    "craft-indesign": ".json,.html,.svg",
    "craft-after-effects": ".json",
    "craft-photoshop": ".json,image/*,.svg",
    "craft-figma": ".json,image/*,.svg",
    "craft-illustrator": ".json,image/*,.svg",
    "craft-premiere": ".json,video/*,image/*",
    "craft-audition": ".json,audio/*",
};
function validateProject(project: CraftProject) {
    if (project.data !== null) validators[project.tool](project.data);
    return project;
}

const toolSubtitles: Record<CraftWorkbenchTool, string> = {
    "craft-photoshop": "编辑图片、文字与图层，支持实时滤镜与 PNG / SVG 导出",
    "craft-figma": "设计界面原型、组件画板与标注，支持一键送入创意画板",
    "craft-illustrator": "编辑矢量路径、几何图形与品牌字标，导出高清 SVG",
    "craft-cad": "绘制平面图、标注尺寸与多图层 CAD 工程，支持 DXF / SVG",
    "craft-ppt": "编辑多页演示文稿与图文排版，支持小影辅助生成与导出",
    "craft-indesign": "专业画册与出版物网格排版，多页管理与导出",
    "craft-after-effects": "关键帧动态图形、时间轴预览与合成导出",
    "craft-premiere": "多轨视频剪辑、画面裁切与成片导出",
    "craft-audition": "多轨音频混音、波形编辑与音量包络",
    "craft-word": "编辑文字、段落、表格与图片，保存完整工程并输出 DOCX / PDF",
    "craft-excel": "多表数据处理、公式计算与 CSV / XLSX 导出",
    "craft-pdf": "阅读、批注与整理 PDF 文档，支持本机保存",
};

function CraftWorkbench({ tool }: { tool: CraftWorkbenchTool }) {
    const [exporters, setExporters] = useState<CraftExporter[]>([]);
    const [file, setFile] = useState<{ file: File; request: number } | null>(null);
    const [error, setError] = useState("");
    const [saveNotice, setSaveNotice] = useState("");
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [workspaceOpen, setWorkspaceOpen] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);
    const onError = useCallback((message: string) => setError(message), []);
    const { project, setProject, projects, directory, setDirectory, saving, saveStatus, save, replaceProject, deleteProject } = useCraftProject(tool, onError);
    const onChange = useCallback((data: unknown) => setProject((current) => (current.id === project.id ? { ...current, data, updatedAt: new Date().toISOString() } : current)), [project.id]);
    const registerExporter = useCallback((items: CraftExporter[]) => setExporters(items), []);
    async function chooseDirectory() {
        const picker = (window as unknown as { showDirectoryPicker?: () => Promise<CraftDirectory> }).showDirectoryPicker;
        if (!picker) {
            setSaveNotice("浏览器不支持文件夹访问，工程使用本机 IndexedDB 自动保存。");
            return;
        }
        try {
            const selected = await picker();
            setSaveNotice("");
            setDirectory(selected);
            await save();
        } catch (error) {
            if (!(error instanceof DOMException && error.name === "AbortError")) onError(craftError(error));
        }
    }
    async function openFile(file: File) {
        setError("");
        try {
            if (/\.json$/i.test(file.name)) {
                const next = validateProject(decodeCraftJSON(await file.text()));
                if (next.tool !== tool) throw new Error(`这是 ${resolveCraftHost(next.tool)?.label} 工程，请在对应工作台打开。`);
                await replaceProject(next);
                setFile(null);
            } else setFile({ file, request: Date.now() });
            setWorkspaceOpen(true);
        } catch (error) {
            onError(craftError(error));
        }
    }
    const startNewProject = () => {
        setWorkspaceOpen(true);
        void replaceProject(newCraftProject(tool))
            .then(() => {
                setFile(null);
                setError("");
            })
            .catch((error) => onError(craftError(error)));
    };
    const openRecentProject = (id: string) => {
        void (async () => {
            try {
                const next = projects.find((item) => item.id === id);
                if (!next) throw new Error("工程已不存在。");
                validateProject(next);
                await replaceProject(next);
                setFile(null);
                setError("");
                setWorkspaceOpen(true);
            } catch (error) {
                onError(craftError(error));
            }
        })();
    };
    const Editor = editors[tool];
    const hostInfo = resolveCraftHost(tool);
    const exports = [...exporters, { label: "Craft JSON 工程（含本机附件）", run: async () => saveAs(new Blob([await portableCraftJSON(project)], { type: "application/json" }), `${project.title}.craft.json`) }];
    return (
        <section className="craft-workbench">
            <header className="craft-header">
                <div className="craft-heading">
                    <span className="craft-mark">{hostInfo?.mark}</span>
                    <h2>{hostInfo?.label}</h2>
                    {!workspaceOpen ? <span className="craft-header-divider">本机工作台</span> : null}
                </div>
                {workspaceOpen ? (
                    <>
                        <Input
                            size="small"
                            className="craft-project-title"
                            aria-label="工程名称"
                            value={project.title}
                            maxLength={120}
                            onChange={(event) => setProject((value) => ({ ...value, title: event.target.value, updatedAt: new Date().toISOString() }))}
                            onBlur={() => {
                                if (!project.title.trim()) setProject((value) => ({ ...value, title: "未命名工程" }));
                            }}
                        />
                        <span className="craft-save-status" role="status">
                            {saveStatus}
                        </span>
                    </>
                ) : (
                    <div className="craft-header-spacer" />
                )}
                <div className="craft-project-actions" role="toolbar" aria-label="工程操作">
                    <Button size="small" onClick={() => void chooseDirectory()}>
                        {directory ? directory.name : "选择文件夹"}
                    </Button>
                    <Button size="small" onClick={startNewProject}>
                        新建工程
                    </Button>
                    <Button size="small" onClick={() => fileInput.current?.click()}>
                        打开文件
                    </Button>
                    <Select
                        size="small"
                        aria-label="本机工程列表"
                        value={workspaceOpen && projects.some((item) => item.id === project.id) ? project.id : undefined}
                        placeholder="本机工程"
                        className="craft-recent-projects"
                        options={projects.map((item) => ({ value: item.id, label: item.title }))}
                        onChange={openRecentProject}
                        classNames={{ popup: { root: "mona-dark-select-popup" } }}
                    />
                    {workspaceOpen ? (
                        <>
                            <Button size="small" loading={saving} onClick={() => void save().catch((error) => onError(craftError(error)))}>
                                保存
                            </Button>
                            <Button size="small" danger icon={<Trash2 size={13} />} disabled={saving || deleting} onClick={() => setDeleteOpen(true)}>
                                删除
                            </Button>
                            <Dropdown
                                classNames={{ root: "mona-dark-dropdown" }}
                                menu={{
                                    items: exports.map((item, index) => ({ key: String(index), label: item.label })),
                                    onClick: ({ key }) => {
                                        const item = exports[Number(key)];
                                        if (item)
                                            void Promise.resolve()
                                                .then(item.run)
                                                .catch((error) => onError(craftError(error)));
                                    },
                                }}
                            >
                                <Button size="small" type="primary">
                                    导出
                                </Button>
                            </Dropdown>
                        </>
                    ) : null}
                    <input
                        ref={fileInput}
                        type="file"
                        accept={acceptFiles[tool]}
                        hidden
                        onChange={(event) => {
                            const selected = event.target.files?.[0];
                            if (selected) void openFile(selected);
                            event.target.value = "";
                        }}
                    />
                </div>
            </header>
            {saveNotice && <Alert type="info" title={saveNotice} closable onClose={() => setSaveNotice("")} />}
            {error && <Alert type="error" title={error} closable onClose={() => setError("")} />}
            {workspaceOpen ? (
                <Editor key={project.id} data={project.data} onChange={onChange} file={file} registerExporter={registerExporter} active onError={onError} />
            ) : (
                <div className="craft-start-stage">
                    <div className="craft-start-card">
                        <span className="craft-start-icon">{hostInfo?.mark}</span>
                        <span className="craft-start-tool">{hostInfo?.label}</span>
                        <h3>开始新的创作</h3>
                        <p>{toolSubtitles[tool]}</p>
                        <div className="craft-start-actions">
                            <Button type="primary" onClick={startNewProject}>
                                + 新建工程
                            </Button>
                            <Button onClick={() => fileInput.current?.click()}>打开文件</Button>
                        </div>
                        {projects.length > 0 ? (
                            <div className="craft-start-recent">
                                <span>最近本机工程</span>
                                <div className="craft-start-recent-list">
                                    {projects.slice(0, 4).map((item) => (
                                        <button key={item.id} type="button" className="craft-start-recent-item" onClick={() => openRecentProject(item.id)}>
                                            <span>{item.title || "未命名工程"}</span>
                                            <small>{new Date(item.updatedAt).toLocaleDateString("zh-CN")}</small>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ) : null}
                    </div>
                    <p className="craft-start-footnote">保存会更新本机工程记录，只写入变化的数据；导出才会生成单独文件。</p>
                </div>
            )}
            <AppModal
                open={deleteOpen}
                title="删除本机工程？"
                onCancel={() => !deleting && setDeleteOpen(false)}
                footer={
                    <>
                        <Button disabled={deleting} onClick={() => setDeleteOpen(false)}>
                            取消
                        </Button>
                        <Button
                            danger
                            type="primary"
                            loading={deleting}
                            onClick={async () => {
                                setDeleting(true);
                                try {
                                    await deleteProject(project.id);
                                    setDeleteOpen(false);
                                } catch (cause) {
                                    onError(craftError(cause));
                                } finally {
                                    setDeleting(false);
                                }
                            }}
                        >
                            删除
                        </Button>
                    </>
                }
            >
                <p>删除「{project.title || "未命名工程"}」后无法恢复。</p>
            </AppModal>
        </section>
    );
}

const INLINE_WORKBENCH_TOOLS = new Set<string>(["craft-photoshop", "craft-figma", "craft-illustrator", "craft-premiere", "craft-audition"]);

export function CraftStudio({ toolSlug }: { toolSlug: string }) {
    const host = resolveCraftHost(toolSlug);
    if (!host) return <Alert type="error" title="未找到本机工作台" />;
    if (host.id === "craft-lightroom") {
        return (
            <Suspense
                fallback={
                    <p className="suite-loading" role="status">
                        正在打开 Lightroom 专业调色…
                    </p>
                }
            >
                <ColorStudio />
            </Suspense>
        );
    }
    if (host.kind === "link" && INLINE_WORKBENCH_TOOLS.has(host.id)) {
        return <CraftWorkbench tool={host.id as CraftInlineWorkbenchTool} key={host.id} />;
    }
    if (host.kind === "external") {
        const runtime = craftRuntime(host.id);
        if (runtime)
            return (
                <section className="craft-runtime">
                    <span className="craft-mark">{host.mark}</span>
                    <h2>{host.label} · 外部运行时</h2>
                    <p>
                        已注册：{runtime.label} · 文件桥 v{runtime.fileBridgeVersion}
                    </p>
                    <iframe title={`${host.label} 扩展运行时`} src={runtime.path} />
                </section>
            );
        return <CraftWorkbench tool={host.id} key={host.id} />;
    }
    if (host.kind === "editor") return <CraftWorkbench tool={host.id} key={host.id} />;
    return <Alert type="error" title={`暂不支持 ${host.label}`} />;
}
