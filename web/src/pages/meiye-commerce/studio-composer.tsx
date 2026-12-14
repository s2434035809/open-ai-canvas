import { Popover } from "antd";
import { ArrowUp, ArrowUpRight, ImagePlus, SlidersHorizontal, Square, X } from "lucide-react";
import { useRef, useState, type RefObject } from "react";
import { Link, useNavigate } from "react-router";

import { createClientUUID } from "@/lib/client-id";
import { MEIYE_COMMERCE_ROOT_PATH as ROOT } from "@/lib/meiye-commerce-routes";
import { modelCapabilityConfigFor } from "@/lib/model-capabilities";
import { writeShopDetailHandoff } from "@/pages/shop/detail-handoff";
import { ShopAgentModel, ShopConversation, type ShopAssistant } from "@/pages/shop/shop-canvas-assistant";
import { resourceVariantUrl } from "@/services/api/meiye-resources";
import { modelDisplayName, selectableModelsByCapability } from "@/stores/use-config-store";
import { platforms } from "./catalog";
import { COMMERCE_IMAGE_ACCEPT, importCommerceImageTransfer, mightContainCommerceImage, readCommerceImageTransfer, type CommerceImageTransfer } from "./image-transfer";
import { commerceScenes } from "./scenes";
import { commerceTools } from "./studio-branches";
import "./studio-composer.css";

function CommerceSettings({ assistant }: { assistant: ShopAssistant }) {
    const { config, brief, setBrief } = assistant;
    const imageModels = selectableModelsByCapability(config, "image");
    const sizes = brief.imageModel ? modelCapabilityConfigFor(config, brief.imageModel).image?.size.values || [] : [];
    return (
        <div className="commerce-studio-settings">
            <label>
                <span>创作场景</span>
                <select value={brief.scene || ""} onChange={(event) => setBrief({ ...brief, scene: event.target.value })}>
                    <option value="">根据需求推荐</option>
                    {commerceScenes.map(({ label }) => (
                        <option key={label}>{label}</option>
                    ))}
                </select>
            </label>
            <label>
                <span>投放平台</span>
                <select value={brief.platform || ""} onChange={(event) => setBrief({ ...brief, platform: event.target.value })}>
                    <option value="">不限平台</option>
                    {platforms.map(([value, label]) => (
                        <option key={value} value={value}>
                            {label}
                        </option>
                    ))}
                </select>
            </label>
            <ShopAgentModel assistant={assistant} />
            <label>
                <span>生图模型</span>
                <select value={brief.imageModel || ""} onChange={(event) => setBrief({ ...brief, imageModel: event.target.value, ratio: "" })}>
                    <option value="">稍后选择</option>
                    {imageModels.map((value) => (
                        <option key={value} value={value}>
                            {modelDisplayName(config, value)}
                        </option>
                    ))}
                </select>
            </label>
            <label>
                <span>画面比例</span>
                <select value={brief.ratio || ""} disabled={!sizes.length} onChange={(event) => setBrief({ ...brief, ratio: event.target.value })}>
                    <option value="">{brief.imageModel ? "跟随模型" : "先选择生图模型"}</option>
                    {sizes.map((size) => (
                        <option key={size}>{size}</option>
                    ))}
                </select>
            </label>
        </div>
    );
}

function CommerceReplyActions({ assistant, videoAvailable }: { assistant: ShopAssistant; videoAvailable: boolean }) {
    const navigate = useNavigate();
    const [error, setError] = useState("");
    const { lastUser, messages } = assistant;
    if (!lastUser) return null;
    const brief = lastUser.brief;
    const scene = commerceScenes.find((item) => item.label === brief?.scene);
    const answer = messages.at(-1)?.text || "";
    const intent = `${brief?.scene || ""} ${lastUser.text}`;
    const hints = [
        ["image?media=video", /视频|短片|运镜|分镜/],
        ["batch", /批量|多模特|一模多衣|多商品/],
        ["canvas", /画布|节点|工作流/],
        ["detail", /详情|套图|套餐|主副图|分屏/],
        ["image", /主图|生图|换装|印花|换脸|白底图/],
    ] as const;
    const matched = (text: string) => hints.find(([path, regex]) => (videoAvailable || path !== "image?media=video") && regex.test(text))?.[0];
    const path = matched(intent) || matched(answer) || "image";
    const tool = commerceTools(videoAvailable).find((item) => item.path === path)!;
    const firstFrame = path === "image?media=video" && brief?.references[0]?.resourceId;
    const plan = () => {
        const id = createClientUUID();
        try {
            writeShopDetailHandoff(id, {
                autoStart: false,
                draft: {
                    instruction: `${lastUser.text}\n\n策划建议：${answer}`.slice(0, 2000),
                    references: brief?.references,
                    platform: brief?.platform || undefined,
                    imageModel: brief?.imageModel || undefined,
                    ratio: brief?.ratio || undefined,
                    imageType: scene?.imageType,
                    count: scene?.count,
                    typeOptions: scene?.distribution ? { distribution: scene.distribution } : undefined,
                },
            });
        } catch {
            setError("无法保存这份策划草稿，请检查浏览器存储空间。");
            return;
        }
        navigate(`${ROOT}/agent?new=${id}`);
    };
    return (
        <div className="commerce-studio-actions">
            <Link className="miora-studio-pill-btn" to={`${ROOT}/${path}${firstFrame ? `&ref=${encodeURIComponent(firstFrame)}` : ""}`}>
                {tool.label} <ArrowUpRight size={14} aria-hidden />
            </Link>
            <button type="button" className="miora-studio-pill-btn" onClick={plan}>
                带入高级策划 <ArrowUpRight size={14} aria-hidden />
            </button>
            {error && (
                <p className="commerce-studio-error" role="alert">
                    {error}
                </p>
            )}
        </div>
    );
}

export function CommerceStudioComposer({ assistant, input, videoAvailable }: { assistant: ShopAssistant; input: RefObject<HTMLTextAreaElement | null>; videoAvailable: boolean }) {
    const { draft, setDraft, brief, setBrief, submit, cancel, running, cancelling, locked, canSend } = assistant;
    const files = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState("");
    const [issue, setIssue] = useState("");
    const disabled = locked || Boolean(uploading);
    const { references } = brief;
    async function addImages(source: CommerceImageTransfer) {
        if (disabled) return;
        setUploading("正在导入商品图…");
        setIssue("");
        try {
            const imported = await importCommerceImageTransfer(source, "primary", {
                existingResourceIds: references.map((ref) => ref.resourceId),
                maxReferences: 16 - references.length,
                onProgress: setUploading,
            });
            setBrief((current) => ({ ...(current || brief), references: [...references, ...imported.references] }));
            setIssue(imported.errors.join("\n"));
        } catch (cause) {
            setIssue(cause instanceof Error ? cause.message : "导入商品图失败，请重试");
        } finally {
            setUploading("");
        }
    }
    return (
        <section
            className="miora-studio-composer"
            aria-label="电商 Agent 对话"
            onDragOver={(event) => {
                if (mightContainCommerceImage(event.dataTransfer)) event.preventDefault();
            }}
            onDrop={(event) => {
                const source = readCommerceImageTransfer(event.dataTransfer);
                if (!source.files.length && !source.resourceId && !source.url) return;
                event.preventDefault();
                event.stopPropagation();
                void addImages(source);
            }}
            onPaste={(event) => {
                if (!mightContainCommerceImage(event.clipboardData)) return;
                const source = readCommerceImageTransfer(event.clipboardData);
                if (!source.files.length && !source.resourceId && !source.url) return;
                event.preventDefault();
                event.stopPropagation();
                void addImages(source);
            }}
        >
            <ShopConversation assistant={assistant} studio>
                <CommerceReplyActions assistant={assistant} videoAvailable={videoAvailable} />
            </ShopConversation>
            {references.length ? (
                <div className="commerce-studio-thumbs creation-scrollbar" aria-label="本轮商品图">
                    {references.map(({ resourceId, name }, index) => (
                        <span key={resourceId}>
                            <img src={resourceVariantUrl(resourceId, "thumbnail")} alt={name || `商品图 ${index + 1}`} />
                            <button type="button" aria-label={`移除商品图 ${index + 1}`} disabled={disabled} onClick={() => setBrief({ ...brief, references: references.filter((ref) => ref.resourceId !== resourceId) })}>
                                <X size={12} aria-hidden />
                            </button>
                        </span>
                    ))}
                </div>
            ) : null}
            {uploading ? <p role="status">{uploading}</p> : null}
            {issue ? (
                <p className="commerce-studio-error" role="alert">
                    {issue}
                </p>
            ) : null}
            <textarea
                ref={input}
                className="miora-studio-composer-input"
                aria-label="电商助手输入"
                placeholder="描述商品创意，或粘贴、拖入商品图…"
                rows={2}
                value={draft}
                disabled={locked}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        if (!uploading) void submit();
                    }
                }}
            />
            <div className="miora-studio-composer-bar">
                <div className="miora-studio-composer-left">
                    <input
                        ref={files}
                        type="file"
                        hidden
                        multiple
                        accept={COMMERCE_IMAGE_ACCEPT}
                        onChange={(event) => {
                            const selected = Array.from(event.target.files || []);
                            event.target.value = "";
                            if (selected.length) void addImages({ files: selected });
                        }}
                    />
                    <button type="button" className="miora-studio-pill-btn" disabled={disabled} onClick={() => files.current?.click()}>
                        <ImagePlus size={16} aria-hidden /> 商品图
                    </button>
                    <Popover trigger="click" placement="bottom" title="创作设置" content={<CommerceSettings assistant={assistant} />}>
                        <button type="button" aria-label="创作设置" className="miora-studio-pill-btn" disabled={disabled}>
                            <SlidersHorizontal size={15} aria-hidden /> {brief.scene || "创作设置"}
                        </button>
                    </Popover>
                </div>
                <div className="miora-studio-composer-right">
                    {running ? (
                        <button type="button" className="miora-studio-send" aria-label="停止电商助手" disabled={cancelling} onClick={() => void cancel()}>
                            <Square size={16} aria-hidden />
                        </button>
                    ) : (
                        <button type="button" className="miora-studio-send" aria-label="发送给电商助手" disabled={!canSend || Boolean(uploading)} onClick={() => void submit()}>
                            <ArrowUp size={20} aria-hidden />
                        </button>
                    )}
                </div>
            </div>
        </section>
    );
}
