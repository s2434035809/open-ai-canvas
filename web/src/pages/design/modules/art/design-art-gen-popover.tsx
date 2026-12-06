import { useState } from "react";
import { Check, ChevronRight, ExternalLink, Film, Image as ImageIcon, Info, Link2, LockOpen, Plus, ScrollText, Sparkles, Store } from "lucide-react";

import { ModelPicker } from "@/components/model-picker";
import type { DesignElement } from "@/lib/design/contracts";
import { BUILTIN_LOVART_SKILLS, useArtXiaoyingStore } from "@/pages/art/art-xiaoying-memory-store";
import { designModelOptionLabel } from "@/pages/design/shared/capabilities";
import type { AddedSkillReference } from "@/services/api/skills";
import type { AiConfig } from "@/stores/use-config-store";
import type { ArtReferenceItem } from "./design-art-types";

export const LOVART_ASPECT_GRID: ReadonlyArray<{
    id: string;
    label: string;
    w: number;
    h: number;
    iconW: number;
    iconH: number;
}> = [
    { id: "1:1", label: "1:1", w: 1024, h: 1024, iconW: 12, iconH: 12 },
    { id: "3:2", label: "3:2", w: 1536, h: 1024, iconW: 15, iconH: 10 },
    { id: "2:3", label: "2:3", w: 1024, h: 1536, iconW: 10, iconH: 15 },
    { id: "4:3", label: "4:3", w: 1365, h: 1024, iconW: 14, iconH: 11 },
    { id: "3:4", label: "3:4", w: 1024, h: 1365, iconW: 11, iconH: 14 },
    { id: "9:16", label: "9:16", w: 1024, h: 1820, iconW: 9, iconH: 16 },
    { id: "1:1(2k)", label: "1:1(2k)", w: 2048, h: 2048, iconW: 12, iconH: 12 },
    { id: "16:9(2k)", label: "16:9(2k)", w: 2048, h: 1152, iconW: 16, iconH: 9 },
    { id: "9:16(2k)", label: "9:16(2k)", w: 1152, h: 2048, iconW: 9, iconH: 16 },
    { id: "16:9(4k)", label: "16:9(4k)", w: 3840, h: 2160, iconW: 16, iconH: 9 },
    { id: "9:16(4k)", label: "9:16(4k)", w: 2160, h: 3840, iconW: 9, iconH: 16 },
    { id: "auto", label: "auto", w: 1024, h: 1024, iconW: 0, iconH: 0 },
];

export function normalizeBackendAspect(aspect: string): string {
    if (aspect.startsWith("16:9")) return "16:9";
    if (aspect.startsWith("9:16")) return "9:16";
    if (aspect.startsWith("1:1")) return "1:1";
    return aspect;
}

export function ArtImageSpecPopover({
    quality,
    width,
    height,
    aspect,
    count,
    onChange,
}: {
    quality: "自动" | "高" | "中" | "低";
    width: number;
    height: number;
    aspect: string;
    count: number;
    onChange: (patch: { quality?: "自动" | "高" | "中" | "低"; width?: number; height?: number; aspect?: string; count?: number }) => void;
}) {
    const [ratioLocked, setRatioLocked] = useState(true);

    return (
        <div className="lovart-spec-popover" role="dialog" aria-label="图像设置" onClick={(e) => e.stopPropagation()}>
            <div className="lovart-spec-title">图像设置</div>

            <div className="lovart-spec-label">质量</div>
            <div className="lovart-spec-quality-row">
                {(["自动", "高", "中", "低"] as const).map((q) => (
                    <button key={q} type="button" className={`lovart-spec-pill ${quality === q ? "is-active" : ""}`} onClick={() => onChange({ quality: q })}>
                        {q}
                    </button>
                ))}
            </div>

            <div className="lovart-spec-label">
                <span>尺寸</span>
                <Info size={12} style={{ opacity: 0.45 }} />
            </div>
            <div className="lovart-spec-size-row">
                <label className="lovart-spec-dim-input">
                    <span>W</span>
                    <input
                        type="number"
                        min={256}
                        max={4096}
                        value={width}
                        onChange={(e) => {
                            const nextW = Math.max(256, Math.min(4096, Number(e.target.value) || 1024));
                            const nextH = ratioLocked ? Math.round((nextW * height) / Math.max(1, width)) : height;
                            onChange({ width: nextW, height: nextH });
                        }}
                    />
                </label>
                <button type="button" className="lovart-spec-lock-btn" onClick={() => setRatioLocked((v) => !v)} title="锁定宽高比">
                    {ratioLocked ? <Link2 size={13} /> : <LockOpen size={13} />}
                </button>
                <label className="lovart-spec-dim-input">
                    <span>H</span>
                    <input
                        type="number"
                        min={256}
                        max={4096}
                        value={height}
                        onChange={(e) => {
                            const nextH = Math.max(256, Math.min(4096, Number(e.target.value) || 1024));
                            const nextW = ratioLocked ? Math.round((nextH * width) / Math.max(1, height)) : width;
                            onChange({ width: nextW, height: nextH });
                        }}
                    />
                </label>
            </div>

            <div className="lovart-spec-label">
                <span>宽高比</span>
                <Info size={12} style={{ opacity: 0.45 }} />
            </div>
            <div className="lovart-spec-aspect-grid">
                {LOVART_ASPECT_GRID.map((item) => (
                    <button key={item.id} type="button" className={`lovart-spec-aspect-card ${aspect === item.id ? "is-active" : ""}`} onClick={() => onChange({ aspect: item.id, width: item.w, height: item.h })}>
                        {item.iconW > 0 ? <span className="lovart-spec-aspect-box" style={{ width: item.iconW, height: item.iconH }} /> : null}
                        <span>{item.label}</span>
                    </button>
                ))}
            </div>

            <div className="lovart-spec-label" style={{ marginTop: 10 }}>
                生成数量
            </div>
            <div className="lovart-spec-quality-row" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
                {[1, 2, 4].map((n) => (
                    <button key={n} type="button" className={`lovart-spec-pill ${count === n ? "is-active" : ""}`} onClick={() => onChange({ count: n })}>
                        {n} 张
                    </button>
                ))}
            </div>
        </div>
    );
}

export function ArtModelPrefsPopover({
    config,
    imageModels,
    videoModels,
    selectedImageModel,
    selectedVideoModel,
    onSelectImageModel,
    onSelectVideoModel,
}: {
    config: AiConfig;
    imageModels: string[];
    videoModels: string[];
    selectedImageModel: string;
    selectedVideoModel: string;
    onSelectImageModel: (m: string) => void;
    onSelectVideoModel: (m: string) => void;
}) {
    const [autoPref, setAutoPref] = useState(true);
    const [tab, setTab] = useState<"image" | "video">("image");
    const list = tab === "image" ? imageModels : videoModels;
    const current = tab === "image" ? selectedImageModel : selectedVideoModel;

    return (
        <div className="lovart-model-prefs-popover" role="dialog" aria-label="模型偏好" onClick={(e) => e.stopPropagation()}>
            <div className="lovart-model-prefs-head">
                <strong>模型偏好</strong>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "rgba(255,255,255,0.72)" }}>
                    <span>自动</span>
                    <button type="button" className={`lovart-switch ${autoPref ? "is-on" : ""}`} onClick={() => setAutoPref((v) => !v)} aria-label="自动选择模型">
                        <span />
                    </button>
                </div>
            </div>

            <div className="lovart-model-prefs-tabs">
                <button type="button" className={tab === "image" ? "is-active" : ""} onClick={() => setTab("image")}>
                    图像模型 (Image)
                </button>
                <button type="button" className={tab === "video" ? "is-active" : ""} onClick={() => setTab("video")}>
                    视频模型 (Video)
                </button>
            </div>

            <div style={{ margin: "10px 0 8px" }}>
                <div className="lovart-model-prefs-sub" style={{ marginBottom: 6 }}>
                    {tab === "image" ? "选择系统图像通道模型" : "选择系统视频通道模型"}
                </div>
                <ModelPicker
                    config={config}
                    value={tab === "image" ? selectedImageModel : selectedVideoModel}
                    capability={tab}
                    onChange={(next) => {
                        setAutoPref(false);
                        if (tab === "image") onSelectImageModel(next);
                        else onSelectVideoModel(next);
                    }}
                    variant="creation"
                    fullWidth
                    popoverClassName="agent-model-picker-popover"
                    showOptionPrices
                    placeholder={tab === "image" ? "选择图像生成模型" : "选择视频生成模型"}
                />
            </div>

            <div className="lovart-model-prefs-sub">{tab === "image" ? "快捷切换" : "快捷视频引擎"}</div>
            <div className="lovart-model-prefs-list">
                {(list.length > 0
                    ? list.map((modelId, idx) => ({
                          id: modelId,
                          title: designModelOptionLabel(config, modelId),
                          desc: tab === "image" ? (idx === 0 ? "快速灵活生成，支持透明底与多参考融合（系统已启用通道）" : "超清商业质感，适合精准局部重绘与排版海报") : "支持首尾帧过渡、运镜控制与高帧率动态生成",
                      }))
                    : tab === "image"
                      ? [
                            { id: "", title: "小影图像引擎 · Flare", desc: "快速灵活生成，支持透明背景与多参考融合" },
                            { id: "sunburst", title: "小影图像引擎 · Sunburst", desc: "旗舰商业画质，专为精准局部改图与字效打造" },
                            { id: "fast", title: "小影轻量灵感通道", desc: "适合高频草图探索与多方案并发比稿" },
                        ]
                      : [
                            { id: "", title: "小影视频引擎 · Cinema", desc: "支持首尾帧平滑运镜与角色动作一致性" },
                            { id: "motion", title: "小影视频引擎 · Motion", desc: "适合电商商品环绕、微距光影与海报动效" },
                        ]
                ).map((item) => {
                    const active = current === item.id || (!current && item.id === "");
                    return (
                        <button
                            key={item.id || item.title}
                            type="button"
                            className={`lovart-model-pref-item ${active ? "is-selected" : ""}`}
                            onClick={() => {
                                setAutoPref(false);
                                if (item.id && item.id !== "sunburst" && item.id !== "fast" && item.id !== "motion") {
                                    if (tab === "image") onSelectImageModel(item.id);
                                    else onSelectVideoModel(item.id);
                                }
                            }}
                        >
                            <span className="lovart-model-pref-icon">{tab === "image" ? <Sparkles size={14} /> : <Film size={14} />}</span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <strong>{item.title}</strong>
                                <small>{item.desc}</small>
                            </div>
                            {active && !autoPref ? <Check size={14} style={{ flexShrink: 0 }} /> : <ChevronRight size={14} style={{ opacity: 0.55, flexShrink: 0 }} />}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

export function ArtSlashSkillPopover({
    query,
    systemSkills,
    onPickSkill,
    onOpenCreateSkill,
    onOpenSkillStore,
}: {
    query: string;
    systemSkills: AddedSkillReference[];
    onPickSkill: (skill: { id: string; name: string; prompt: string }) => void;
    onOpenCreateSkill: () => void;
    onOpenSkillStore: () => void;
}) {
    const [tab, setTab] = useState<"explore" | "favorites" | "personal">("explore");
    const store = useArtXiaoyingStore();
    const q = query.trim().toLowerCase();

    const exploreItems = [...BUILTIN_LOVART_SKILLS.map((s) => ({ id: s.id, name: s.name, prompt: s.prompt })), ...systemSkills.map((s) => ({ id: s.skillId, name: s.skillName, prompt: `请调用技能「${s.skillName}」完成当前画布设计：` }))].filter(
        (item) => !q || item.name.toLowerCase().includes(q),
    );

    const favItems = BUILTIN_LOVART_SKILLS.filter((s) => store.favoriteSkillIds.includes(s.id))
        .map((s) => ({ id: s.id, name: s.name, prompt: s.prompt }))
        .filter((item) => !q || item.name.toLowerCase().includes(q));

    const personalItems = store.personalSkills.map((s) => ({ id: s.id, name: s.name, prompt: s.promptTemplate })).filter((item) => !q || item.name.toLowerCase().includes(q));

    const rows = tab === "explore" ? exploreItems : tab === "favorites" ? favItems : personalItems;

    return (
        <div className="lovart-slash-popover" role="listbox" aria-label="技能选择菜单" onClick={(e) => e.stopPropagation()}>
            <div className="lovart-slash-head">
                <strong>技能</strong>
                <div style={{ display: "flex", gap: 4 }}>
                    <button type="button" className="art-icon-btn" title="创建个人技能" onClick={onOpenCreateSkill}>
                        <Plus size={14} />
                    </button>
                    <button type="button" className="art-icon-btn" title="前往技能中心" onClick={onOpenSkillStore}>
                        <Store size={14} />
                    </button>
                </div>
            </div>
            <div className="lovart-slash-tabs">
                {(
                    [
                        ["explore", "探索"],
                        ["favorites", "收藏"],
                        ["personal", "个人"],
                    ] as const
                ).map(([id, label]) => (
                    <button key={id} type="button" className={tab === id ? "is-active" : ""} onClick={() => setTab(id)}>
                        {label}
                    </button>
                ))}
            </div>
            <div className="lovart-slash-list">
                {rows.map((item) => (
                    <button key={item.id} type="button" className="lovart-slash-row" onClick={() => onPickSkill(item)}>
                        <ScrollText size={14} style={{ opacity: 0.7, flexShrink: 0 }} />
                        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.name}</span>
                        <small className="lovart-slash-detail">
                            详情 <ExternalLink size={10} />
                        </small>
                    </button>
                ))}
                {rows.length === 0 ? <div style={{ padding: 14, fontSize: 12, color: "rgba(255,255,255,0.45)" }}>未匹配到对应 Skill</div> : null}
            </div>
        </div>
    );
}

export function ArtAtMentionPopover({ query, elements, references, onPickMention }: { query: string; elements: DesignElement[]; references: ArtReferenceItem[]; onPickMention: (label: string, elementId?: string, refId?: string) => void }) {
    const q = query.trim().toLowerCase();
    const elRows = elements
        .map((el, idx) => ({
            id: el.id,
            label: el.name || (el.kind === "text" ? el.text.slice(0, 14) : `${el.kind === "image" ? "图片" : "图层"} ${idx + 1}`),
            kind: "画布图层",
        }))
        .filter((r) => !q || r.label.toLowerCase().includes(q));

    const refRows = references.map((r) => ({ id: r.id, label: r.name, kind: "参考素材" })).filter((r) => !q || r.label.toLowerCase().includes(q));

    return (
        <div className="lovart-slash-popover" role="listbox" aria-label="引用参考菜单" onClick={(e) => e.stopPropagation()}>
            <div className="lovart-slash-head">
                <strong>引用画布图层与参考</strong>
            </div>
            <div className="lovart-slash-list">
                {elRows.map((item) => (
                    <button key={item.id} type="button" className="lovart-slash-row" onClick={() => onPickMention(item.label, item.id, undefined)}>
                        <ImageIcon size={14} style={{ opacity: 0.7 }} />
                        <span style={{ flex: 1 }}>{item.label}</span>
                        <small style={{ opacity: 0.45 }}>{item.kind}</small>
                    </button>
                ))}
                {refRows.map((item) => (
                    <button key={item.id} type="button" className="lovart-slash-row" onClick={() => onPickMention(item.label, undefined, item.id)}>
                        <ImageIcon size={14} style={{ opacity: 0.7 }} />
                        <span style={{ flex: 1 }}>{item.label}</span>
                        <small style={{ opacity: 0.45 }}>{item.kind}</small>
                    </button>
                ))}
                {elRows.length === 0 && refRows.length === 0 ? <div style={{ padding: 14, fontSize: 12, color: "rgba(255,255,255,0.45)" }}>画布或参考库暂无可引用对象，可先导入图片</div> : null}
            </div>
        </div>
    );
}
