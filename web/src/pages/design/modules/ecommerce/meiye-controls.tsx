import { useRef } from "react";
import { Checkbox, ConfigProvider, Input, InputNumber, Select } from "antd";
import { ImagePlus, Images, Plus, X } from "lucide-react";
import { IconButton } from "@/components/ui/base/buttons";
import { SegmentedControl } from "@/components/ui/base/segmented-control";
import { CapabilityBanner } from "@/pages/design/shared/capability-banner";
import { AGES, BODIES, FACE_STYLES, GARMENT_TYPES, GENDERS, HAIR_COLORS, HAIRSTYLES, MARKETS, POSE_EXAMPLES, SCENES, tryOnFunction, type TryOnSlot } from "@/pages/ecommerce/tryon/tryon-kinds";
import { castingSelectable, distributionNote, missingInput, tryOnUnits, usesAiModel } from "@/pages/ecommerce/tryon/tryon-plan";
import type { MeiyeOptions } from "./meiye-workflow";
import type { EcommerceWorkspace } from "./use-ecommerce-workspace";
import "./meiye.css";

const namedOptions = (items: string[]) => items.map((value) => ({ value, label: value }));

export function MeiyeControls({ workspace: w }: { workspace: EcommerceWorkspace }) {
    const draft = w.workflowDraft!;
    const config = tryOnFunction(draft.fn);
    const options = w.meiyeOptions;
    const set = <K extends keyof MeiyeOptions>(key: K, value: MeiyeOptions[K]) => w.setMeiyeOptions((current) => ({ ...current, [key]: value }));
    const hasAi = draft.fn === "multi-model" || draft.fn === "multi-outfit";
    const smartFace = draft.fn === "smart-face" || draft.fn === "smart-head";
    const showCasting = usesAiModel(draft) || smartFace;
    const missing = missingInput(draft);

    return (
        <ConfigProvider componentDisabled={w.busy}>
            <fieldset className="decom-fields decom-meiye" disabled={w.busy}>
                <CapabilityBanner capability="image" compact />
                <p className="decom-meiye-intro">{config.description}</p>
                {hasAi && (
                    <section className="decom-form-section">
                        <div className="decom-section-label">
                            <h2>模特来源</h2>
                        </div>
                        <SegmentedControl
                            block
                            value={options.modelSource}
                            onChange={(value) => set("modelSource", value)}
                            ariaLabel="模特来源"
                            options={[
                                { value: "upload", label: "上传模特" },
                                { value: "ai", label: "AI 原创模特" },
                            ]}
                        />
                    </section>
                )}
                <section className="decom-form-section">
                    <div className="decom-section-label">
                        <h2>参考素材</h2>
                        <span>按用途分别上传</span>
                    </div>
                    <div className="decom-meiye-slots">
                        {config.slots
                            .filter((slot) => !(slot.key === "model" && usesAiModel(draft)))
                            .map((slot) => (
                                <MeiyeUploadSlot key={slot.key} slot={slot} workspace={w} />
                            ))}
                    </div>
                </section>
                {showCasting && (
                    <section className="decom-form-section decom-meiye-options">
                        <div className="decom-section-label">
                            <h2>人物方向</h2>
                        </div>
                        <label>
                            国家与地区
                            <Select aria-label="国家与地区" mode="multiple" value={options.markets} options={MARKETS.map((entry) => ({ value: entry.id, label: entry.label }))} onChange={(value) => set("markets", value)} optionFilterProp="label" />
                        </label>
                        {smartFace && (
                            <Checkbox checked={options.keepGender} onChange={(event) => set("keepGender", event.target.checked)}>
                                沿用原图性别与年龄感
                            </Checkbox>
                        )}
                        {(!smartFace || !options.keepGender) && (
                            <div className="decom-meiye-pair">
                                <label>
                                    性别
                                    <Select aria-label="模特性别" value={options.gender} options={GENDERS} onChange={(value) => set("gender", value)} />
                                </label>
                                <label>
                                    年龄
                                    <Select aria-label="模特年龄" value={options.age} options={AGES} onChange={(value) => set("age", value)} />
                                </label>
                            </div>
                        )}
                        {usesAiModel(draft) && (
                            <label>
                                体型
                                <Select aria-label="模特体型" value={options.body} options={BODIES} onChange={(value) => set("body", value)} />
                            </label>
                        )}
                        {castingSelectable(draft) && (
                            <label>
                                人物一致性
                                <Select
                                    aria-label="人物一致性"
                                    value={options.casting}
                                    options={[
                                        { value: "smart", label: "每张不同人物" },
                                        { value: "unified", label: "整组统一人物" },
                                    ]}
                                    onChange={(value) => set("casting", value)}
                                />
                            </label>
                        )}
                        {(options.casting === "unified" || (draft.fn === "multi-outfit" && usesAiModel(draft))) && <p className="decom-muted">先生成首张，后续图片使用首张成片保持人物一致。</p>}
                        {smartFace && (
                            <label>
                                面孔气质
                                <Select aria-label="面孔气质" mode="multiple" value={options.faceStyles} options={namedOptions(FACE_STYLES)} onChange={(value) => set("faceStyles", value)} />
                            </label>
                        )}
                        {draft.fn === "smart-head" && (
                            <div className="decom-meiye-pair">
                                <label>
                                    发型
                                    <Select aria-label="发型" value={options.hairstyle} options={namedOptions(HAIRSTYLES)} onChange={(value) => set("hairstyle", value)} />
                                </label>
                                <label>
                                    发色
                                    <Select aria-label="发色" value={options.hairColor} options={namedOptions(HAIR_COLORS)} onChange={(value) => set("hairColor", value)} />
                                </label>
                            </div>
                        )}
                    </section>
                )}
                {draft.fn === "multi-outfit" && (
                    <section className="decom-form-section">
                        <div className="decom-section-label">
                            <h2>穿搭方式</h2>
                        </div>
                        <SegmentedControl
                            block
                            value={options.outfitMode}
                            onChange={(value) => set("outfitMode", value)}
                            ariaLabel="穿搭方式"
                            options={[
                                { value: "each", label: "逐件上身" },
                                { value: "set", label: "组合成套" },
                            ]}
                        />
                    </section>
                )}
                {draft.fn === "pose" && (
                    <section className="decom-form-section decom-meiye-options">
                        <label>
                            文本姿势（可与参考图一起使用）
                            <Select aria-label="文本姿势" mode="tags" value={options.poses} options={namedOptions(POSE_EXAMPLES)} onChange={(value) => set("poses", value.slice(0, 14))} placeholder="选择或输入动作，按回车添加" />
                        </label>
                    </section>
                )}
                {config.scenes && (
                    <section className="decom-form-section decom-meiye-options">
                        <div className="decom-section-label">
                            <h2>场景与服装</h2>
                        </div>
                        <label>
                            场景方式
                            <Select
                                aria-label="场景方式"
                                value={options.sceneMode}
                                options={[
                                    { value: "keep", label: usesAiModel(draft) ? "自动搭配场景" : "保持原图" },
                                    { value: "smart", label: "轮换拍摄场景" },
                                    { value: "custom", label: "选择拍摄场景" },
                                ]}
                                onChange={(value) => set("sceneMode", value)}
                            />
                        </label>
                        {options.sceneMode === "custom" && (
                            <label>
                                场景
                                <Select aria-label="拍摄场景" mode="multiple" value={options.scenes} options={SCENES.map((entry) => ({ value: entry.id, label: entry.label }))} onChange={(value) => set("scenes", value)} />
                            </label>
                        )}
                        <label>
                            服装类型
                            <Select aria-label="服装类型" value={options.garmentType} options={GARMENT_TYPES.map((entry) => ({ value: entry.id, label: entry.label }))} onChange={(value) => set("garmentType", value)} />
                        </label>
                    </section>
                )}
                {draft.fn === "print" && (
                    <section className="decom-form-section decom-meiye-options">
                        <label>
                            提取方式
                            <Select
                                aria-label="印花提取方式"
                                value={options.printMode}
                                options={[
                                    { value: "motif", label: "单独图案 · 纯白底" },
                                    { value: "flat", label: "平铺展开" },
                                    { value: "seamless", label: "四方连续" },
                                ]}
                                onChange={(value) => set("printMode", value)}
                            />
                        </label>
                        <Checkbox checked={options.flatten} onChange={(event) => set("flatten", event.target.checked)}>
                            去除褶皱与明暗，平整还原图案
                        </Checkbox>
                        <p className="decom-muted">输出格式由所选模型返回；单独图案使用纯白背景。</p>
                    </section>
                )}
                <section className="decom-form-section decom-meiye-options">
                    <div className="decom-section-label">
                        <h2>补充要求</h2>
                        <span>选填</span>
                    </div>
                    <Input.TextArea aria-label="梅野补充要求" value={w.instruction} onChange={(event) => w.setInstruction(event.target.value)} placeholder={config.placeholder} maxLength={500} showCount autoSize={{ minRows: 3, maxRows: 6 }} />
                    <div className="decom-meiye-suggestions">
                        {config.examples.slice(0, 2).map((example) => (
                            <button type="button" key={example} disabled={w.busy} onClick={() => w.setInstruction(example)}>
                                {example}
                            </button>
                        ))}
                    </div>
                </section>
                {draft.fn === "face-swap" && (
                    <Checkbox checked={options.consent} onChange={(event) => set("consent", event.target.checked)}>
                        已取得所上传人物的肖像使用授权
                    </Checkbox>
                )}
                <section className="decom-form-section decom-meiye-options">
                    <div className="decom-section-label">
                        <h2>输出设置</h2>
                    </div>
                    <div className="decom-meiye-pair">
                        <label>
                            图片数量
                            <InputNumber aria-label="梅野图片数量" min={tryOnUnits(draft)} max={20} precision={0} value={draft.count} onChange={(value) => value != null && set("count", Number(value))} />
                        </label>
                        <label>
                            比例
                            <Select aria-label="梅野图片比例" value={w.ratio} options={[{ value: "auto", label: "跟随原图" }, ...namedOptions(["1:1", "3:4", "4:3", "9:16", "16:9", "2:3", "3:2"])]} onChange={w.setRatio} />
                        </label>
                    </div>
                    <label>
                        分辨率
                        <Select aria-label="梅野图片分辨率" value={w.resolution} options={namedOptions(["1K", "2K", "4K"])} onChange={w.setResolution} />
                    </label>
                    {distributionNote(draft) && <p className="decom-muted">{distributionNote(draft)}</p>}
                    {missing && (
                        <p className="decom-muted" role="status">
                            {missing}
                        </p>
                    )}
                </section>
            </fieldset>
        </ConfigProvider>
    );
}

export function MeiyeGuidance({ workspace: w }: { workspace: EcommerceWorkspace }) {
    const config = tryOnFunction(w.workflowDraft!.fn);
    return (
        <div className="decom-roi-intro decom-meiye-guidance">
            <Images size={32} aria-hidden />
            <h2>{config.label}</h2>
            <p>{config.description}</p>
            <p className="decom-muted">在参数面板按用途上传素材，选择系统图片模型后开始生成。</p>
            <div className="decom-meiye-suggestions">
                {config.examples.map((example) => (
                    <button type="button" key={example} disabled={w.busy} onClick={() => w.setInstruction(example)}>
                        {example}
                    </button>
                ))}
            </div>
        </div>
    );
}

function MeiyeUploadSlot({ slot, workspace: w }: { slot: TryOnSlot; workspace: EcommerceWorkspace }) {
    const input = useRef<HTMLInputElement>(null);
    const images = w.meiyeInputs.filter((entry) => entry.slot === slot.key);
    const full = images.length >= slot.max;
    const choose = (files: File[]) => {
        if (files.length && !w.busy) void w.importMeiyeFiles(slot.key, files);
    };
    return (
        <div
            className="decom-meiye-slot"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
                event.preventDefault();
                choose(Array.from(event.dataTransfer.files));
            }}
        >
            <header>
                <strong>
                    {slot.label}
                    {slot.min ? <span>必填</span> : <span>可选</span>}
                </strong>
                <small>
                    {images.length} / {slot.max}
                </small>
            </header>
            <input
                ref={input}
                type="file"
                hidden
                aria-label={`上传${slot.label}`}
                accept="image/png,image/jpeg,image/webp"
                multiple={slot.max > 1}
                onChange={(event) => {
                    const files = Array.from(event.currentTarget.files || []);
                    event.currentTarget.value = "";
                    choose(files);
                }}
            />
            <div className="decom-meiye-upload-list">
                {images.map(({ media }) => (
                    <div className="decom-meiye-thumb" key={media.id}>
                        <img src={media.dataUrl} alt={media.name} />
                        <IconButton icon={X} size="sm" aria-label={`移除${slot.label} ${media.name}`} disabled={w.busy} onClick={() => w.removeMeiyeInput(media.id)} />
                    </div>
                ))}
                {!full && (
                    <button type="button" className="decom-meiye-upload" aria-label={`添加${slot.label}`} disabled={w.busy} onClick={() => input.current?.click()}>
                        {images.length ? <Plus size={20} aria-hidden /> : <ImagePlus size={23} aria-hidden />}
                        <span>{images.length ? "添加" : "上传图片"}</span>
                    </button>
                )}
            </div>
            <p>{slot.note}</p>
        </div>
    );
}
