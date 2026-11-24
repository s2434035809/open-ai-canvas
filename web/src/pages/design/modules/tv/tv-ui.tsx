import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Select } from "antd";
import { Link } from "react-router";
import { Box, Check, Clapperboard, Clock3, FileText, Film, Images, LayoutPanelTop, Plus, Save, Trash2, type LucideIcon } from "lucide-react";
import { AssetPickerModal } from "@/components/canvas/asset-picker-modal";
import { ModelPicker } from "@/components/model-picker";
import { AppModal } from "@/components/ui/product/app-modal";
import { useDesignGeneration } from "../../shared/use-design-generation";
import { importTvMedia, tvError, uploadTvMedia } from "./tv-media";
import type { TvMedia, TvMediaKind } from "./tv-model";

export function TvNotice({ error, notice }: { error?: string; notice?: string }) {
    return error ? (
        <div role="alert" className="tv-notice is-error">
            {error}
        </div>
    ) : notice ? (
        <div role="status" className="tv-notice">
            {notice}
        </div>
    ) : null;
}

type ProjectHeaderProps = {
    title: string;
    setTitle: (value: string) => void;
    status: string;
    saving: boolean;
    loading: boolean;
    save: () => Promise<string>;
    reset: () => void;
    projects: Array<{ id: string; title: string }>;
    href: (id: string) => string;
    error?: string;
    historyError?: string;
    newLabel?: string;
    recentLabel?: string;
    beforeSave?: ReactNode;
    children?: ReactNode;
    id?: string;
    remove?: () => Promise<void>;
    removeById?: (targetId: string) => Promise<void>;
};
export function TvProjectHeader(props: ProjectHeaderProps) {
    const [error, setError] = useState("");
    const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
    const [deleting, setDeleting] = useState(false);
    return (
        <>
            <header className="tv-project-header">
                <Box size={16} className="tv-header-cube" aria-hidden />
                <input aria-label="工程名称" value={props.title} onChange={(e) => props.setTitle(e.target.value)} />
                <span className="tv-muted">{props.status}</span>
                <Button size="small" className="tv-header-pill" icon={<Plus size={13} />} onClick={props.reset} disabled={props.saving}>
                    {props.newLabel || "新建工程"}
                </Button>
                <details className="tv-recent">
                    <summary>
                        <Clock3 size={13} aria-hidden />
                        <span>{props.recentLabel || "最近项目"}</span>
                    </summary>
                    <div>
                        {props.historyError ? (
                            <p role="alert">{props.historyError}</p>
                        ) : !props.projects.length ? (
                            <p>保存后，工程会出现在这里。</p>
                        ) : (
                            props.projects.map((item) => (
                                <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                                    <Link to={props.href(item.id)} style={{ flex: 1, minWidth: 0 }}>
                                        {item.title}
                                    </Link>
                                    {(props.removeById || props.remove) && (
                                        <button
                                            type="button"
                                            aria-label={`删除工程 ${item.title}`}
                                            title="删除工程"
                                            disabled={deleting || props.saving}
                                            onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                setDeleteTarget(item);
                                            }}
                                            style={{
                                                flexShrink: 0,
                                                width: 24,
                                                height: 24,
                                                display: "inline-flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                border: 0,
                                                borderRadius: 6,
                                                background: "transparent",
                                                color: "#a1a1aa",
                                                cursor: "pointer",
                                            }}
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    )}
                                </div>
                            ))
                        )}
                    </div>
                </details>
                <div className="tv-spacer" />
                {props.beforeSave}
                <Button
                    type="primary"
                    className="tv-save-white-cta"
                    icon={<Save size={14} />}
                    loading={props.saving}
                    disabled={props.loading}
                    onClick={() => {
                        void props.save().catch((cause) => setError(tvError(cause)));
                    }}
                >
                    保存
                </Button>
                {props.id && (props.remove || props.removeById) && (
                    <Button
                        size="small"
                        danger
                        type="text"
                        icon={<Trash2 size={14} />}
                        aria-label="删除当前工程"
                        title="删除当前工程"
                        disabled={props.loading || props.saving || deleting}
                        onClick={() => setDeleteTarget({ id: props.id!, title: props.title || "当前工程" })}
                    />
                )}
                {props.children}
            </header>
            <TvNotice error={props.error || error} />
            <AppModal
                open={Boolean(deleteTarget)}
                title="删除工程？"
                onCancel={() => !deleting && setDeleteTarget(null)}
                footer={
                    <>
                        <Button disabled={deleting} onClick={() => setDeleteTarget(null)}>
                            取消
                        </Button>
                        <Button
                            danger
                            type="primary"
                            loading={deleting}
                            onClick={async () => {
                                if (!deleteTarget) return;
                                setDeleting(true);
                                setError("");
                                try {
                                    if (props.removeById) await props.removeById(deleteTarget.id);
                                    else if (props.remove && deleteTarget.id === props.id) await props.remove();
                                    setDeleteTarget(null);
                                } catch (cause) {
                                    setError(tvError(cause));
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
                <p>删除「{deleteTarget?.title || "未命名工程"}」后无法恢复。</p>
            </AppModal>
        </>
    );
}

const stepIcons: Record<string, LucideIcon> = { 剧本: FileText, 资产: Images, 分镜: LayoutPanelTop, 镜头: Clapperboard, 成片: Film };

export function TvSteps({ steps, current, completed, onChange }: { steps: readonly string[]; current: number; completed?: readonly boolean[]; onChange: (step: number) => void }) {
    return (
        <nav className="tv-steps" aria-label="制作步骤">
            {steps.map((label, index) => {
                const Icon = stepIcons[label];
                const complete = Boolean(completed?.[index]);
                return (
                    <button
                        type="button"
                        key={label}
                        className={complete ? "is-complete" : undefined}
                        aria-current={current === index ? "step" : undefined}
                        aria-label={completed ? `${label}，${complete ? "已完成" : "待制作"}` : label}
                        onClick={() => onChange(index)}
                    >
                        <span className="tv-step-icon" aria-hidden>
                            {Icon ? <Icon size={17} /> : index + 1}
                            {complete && <Check className="tv-step-check" size={10} />}
                        </span>
                        {label}
                    </button>
                );
            })}
        </nav>
    );
}

export function TvMediaImport({ kinds, onImport, disabled, label = "上传素材" }: { kinds: TvMediaKind[]; onImport: (media: TvMedia) => void | Promise<void>; disabled?: boolean; label?: string }) {
    const [picker, setPicker] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const input = useRef<HTMLInputElement>(null);
    const controller = useRef<AbortController | null>(null);
    useEffect(() => () => controller.current?.abort(), []);
    const run = async (job: (signal: AbortSignal) => Promise<void>) => {
        if (controller.current) return;
        const operation = new AbortController();
        controller.current = operation;
        setBusy(true);
        setError("");
        try {
            await job(operation.signal);
        } catch (cause) {
            if (!operation.signal.aborted) setError(tvError(cause));
        } finally {
            if (controller.current === operation) {
                controller.current = null;
                setBusy(false);
            }
        }
    };
    return (
        <>
            <div className="tv-inline">
                <Button disabled={disabled} loading={busy} onClick={() => input.current?.click()}>
                    {label}
                </Button>
                <Button disabled={disabled || busy} onClick={() => setPicker(true)}>
                    从资产库选择
                </Button>
            </div>
            <input
                ref={input}
                type="file"
                hidden
                accept={kinds.map((kind) => `${kind}/*`).join(",")}
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    const kind = kinds.find((value) => file.type.startsWith(`${value}/`));
                    if (!kind) {
                        setError("文件类型不符合当前素材槽要求。");
                        return;
                    }
                    void run(async (signal) => onImport(await uploadTvMedia(file, kind, file.name, signal)));
                }}
            />
            <AssetPickerModal
                open={picker}
                onClose={() => setPicker(false)}
                multiple
                onInsert={async (items) => {
                    setPicker(false);
                    await run(async (signal) => {
                        const accepted = items.filter((item) => kinds.includes(item.kind as TvMediaKind));
                        if (!accepted.length) throw new Error("请选择当前工具支持的媒体类型。");
                        for (const item of accepted) await onImport(await importTvMedia(item, signal));
                    });
                }}
            />
            <TvNotice error={error} />
        </>
    );
}

export function TvModelPicker({ generation, capability, value, onChange }: { generation: ReturnType<typeof useDesignGeneration>; capability: "image" | "video"; value: string; onChange: (value: string) => void }) {
    return (
        <ModelPicker
            config={generation.config}
            value={value}
            onChange={onChange}
            capability={capability}
            modelFilter={(model) => generation.models[capability].includes(model)}
            showSelectedPrice={false}
            showOptionPrices={false}
            popoverClassName="mona-model-picker-popover"
        />
    );
}

export function TvField({ label, children }: { label: string; children: ReactNode }) {
    return (
        <label className="tv-field">
            <span>{label}</span>
            {children}
        </label>
    );
}

export function TvRatio({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    return <Select value={value} onChange={onChange} options={["16:9", "9:16", "3:4", "4:3", "1:1", "2.39:1"].map((value) => ({ value, label: value }))} classNames={{ popup: { root: "mona-dark-select-popup" } }} />;
}
