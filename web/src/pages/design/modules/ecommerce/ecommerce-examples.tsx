import { useId } from "react";
import { Button } from "antd";
import { ArrowRight, BookOpen, Check, Film, Package, Shirt } from "lucide-react";

import type { EcommerceTool } from "./catalog";
import sampleProductUrl from "./sample-product.svg";

type ExampleContent = { title: string; description: string; labels: [string, string, string, string] };

function exampleContent(tool: EcommerceTool): ExampleContent {
    if (tool.isLearning) {
        return { title: "把创作方法变成下一步操作", description: `围绕「${tool.name}」提出问题，小影会结合商品案例讲解方法与操作步骤。`, labels: ["认识商品", "拆解构图", "组织信息", "检查细节"] };
    }
    if (/详情页|A\+/.test(tool.name)) {
        return { title: "从首屏到规格，讲清商品价值", description: "上传商品参考，补充核心卖点与规格。按阅读顺序规划详情页，保持各屏商品与视觉一致。", labels: ["首屏主视觉", "核心卖点", "场景对比", "规格参数"] };
    }
    switch (tool.archetype) {
        case "multi-slot-image":
            return /SKU|多尺寸/.test(tool.name)
                ? { title: "统一视觉，清楚区分每款商品", description: `为「${tool.name}」补充款式与规格，逐张调整用途、比例和分辨率。`, labels: ["款式主图", "颜色对比", "规格说明", "细节展示"] }
                : { title: "一款商品，展开成套视觉", description: `上传商品图，使用「${tool.name}」规划不同用途。逐张补充要求，让整组画面保持一致。`, labels: ["商品主图", "使用场景", "卖点版式", "细节特写"] };
        case "model-tryon":
            return { title: "让商品自然融入人物与穿搭", description: `为「${tool.name}」上传商品，选择模特或人物参考，补充穿着、姿态和场景要求。`, labels: ["商品参考", "上身正面", "穿搭场景", "材质细节"] };
        case "ecommerce-video":
            return { title: "把商品卖点变成镜头", description: `使用「${tool.name}」描述镜头与动作，以商品图为参考，交由系统视频模型生成。`, labels: ["开场展示", "使用镜头", "卖点镜头", "细节定格"] };
        case "text-and-listing":
            return tool.categorySlug === "listing"
                ? { title: "把商品事实整理成上架文案", description: `为「${tool.name}」填写商品信息、目标市场与语言，小影会整理标题、卖点与规格文案。`, labels: ["商品信息", "标题方向", "卖点结构", "规格文案"] }
                : { title: "围绕商品事实，分析再创作", description: `为「${tool.name}」提供商品资料与目标，小影会返回可编辑的分析或文案。`, labels: ["商品事实", "场景分析", "表达建议", "细节核对"] };
        case "local-utility":
            return { title: "本地图片，直接处理", description: `「${tool.name}」在当前浏览器中执行。上传图片，调整处理参数后查看结果。`, labels: ["原图检查", "处理范围", "尺寸与格式", "结果核对"] };
        case "one-sentence-agent":
            return { title: "一句话，小影展开创作方案", description: "描述商品、用途与希望的效果。小影先规划每张画面，由你确认后再使用系统模型生成。", labels: ["商品定位", "场景方向", "卖点规划", "细节要求"] };
        case "single-image-edit":
            return { title: `用「${tool.name}」打磨商品画面`, description: "上传商品参考，说明需要调整的位置与目标效果，保留真实外观和关键信息。", labels: ["商品主体", "背景与光线", "构图与版式", "包装细节"] };
    }
}

function SampleBottle({ transform }: { transform: string }) {
    const clipId = useId();
    return (
        <g transform={transform}>
            <defs>
                <clipPath id={clipId}>
                    <path d="M233 143h134q11 0 11 11v48q17 7 17 24v328q0 33-33 33H238q-33 0-33-33V226q0-17 17-24v-48q0-11 11-11Z" />
                </clipPath>
            </defs>
            <image href={sampleProductUrl} width="600" height="700" clipPath={`url(#${clipId})`} />
        </g>
    );
}

function SampleComposition({ variant, label }: { variant: number; label: string }) {
    return (
        <svg className="decom-example-artwork" viewBox="0 0 240 240" role="img" aria-label={`${label}：植物润肤乳内置设计示意`}>
            <rect width="240" height="240" fill="var(--user-surface-muted)" />
            {variant === 0 && (
                <>
                    <rect x="16" y="16" width="208" height="208" fill="var(--user-surface)" />
                    <ellipse cx="120" cy="218" rx="43" ry="6" fill="var(--user-ink)" opacity=".06" />
                    <SampleBottle transform="translate(12 7) scale(.36)" />
                    <text x="120" y="36" textAnchor="middle" className="decom-example-art-title">
                        BOTANIC
                    </text>
                </>
            )}
            {variant === 1 && (
                <>
                    <path d="M0 170h240v70H0Z" fill="var(--user-surface)" />
                    <path
                        d="M165 185c-4-40 11-98 46-141m-36 108c-35-8-42-33-37-52 26 11 39 27 37 52m13-33c29-3 43-25 40-44-26 7-41 21-40 44m9-34c-20-7-28-24-26-40 18 7 29 21 26 40"
                        fill="none"
                        stroke="var(--user-ink-soft)"
                        strokeWidth="1.4"
                        opacity=".5"
                    />
                    <ellipse cx="93" cy="207" rx="48" ry="7" fill="var(--user-ink)" opacity=".06" />
                    <SampleBottle transform="translate(-15 -8) scale(.36)" />
                    <text x="24" y="30" className="decom-example-art-caption">
                        DAILY RITUAL
                    </text>
                </>
            )}
            {variant === 2 && (
                <>
                    <rect x="127" width="113" height="240" fill="var(--user-surface)" />
                    <SampleBottle transform="translate(62 -6) scale(.36)" />
                    <text x="18" y="45" className="decom-example-art-title">
                        日常润肤
                    </text>
                    <path d="M18 60h75" stroke="var(--user-border-strong)" />
                    <text x="18" y="85" className="decom-example-art-caption">
                        包装细节
                    </text>
                    <text x="18" y="105" className="decom-example-art-caption">
                        植物视觉
                    </text>
                    <text x="18" y="125" className="decom-example-art-caption">
                        300 ml
                    </text>
                    <text x="18" y="213" className="decom-example-art-caption">
                        版式示意
                    </text>
                </>
            )}
            {variant === 3 && (
                <>
                    <SampleBottle transform="translate(-126 -185) scale(.82)" />
                    <text x="120" y="32" textAnchor="middle" className="decom-example-art-caption">
                        标签与材质特写
                    </text>
                </>
            )}
        </svg>
    );
}

export function EcommerceExamples({ tool, busy, onUse, intro = false }: { tool: EcommerceTool; busy: boolean; onUse: () => void; intro?: boolean }) {
    const content = exampleContent(tool);
    const ExampleIcon = tool.archetype === "ecommerce-video" ? Film : tool.archetype === "text-and-listing" ? BookOpen : tool.archetype === "model-tryon" ? Shirt : Package;
    return (
        <div className="decom-examples">
            <div className="decom-examples-intro">
                <div className="decom-examples-icon">
                    <ExampleIcon size={28} strokeWidth={1.4} aria-hidden />
                </div>
                <span className="decom-eyebrow">
                    {tool.name} · {intro ? "从商品参考开始" : "设计示意"}
                </span>
                <h2>{content.title}</h2>
                <p>{content.description}</p>
            </div>
            <div className="decom-example-board">
                <div className="decom-example-source">
                    <img src={sampleProductUrl} alt="植物润肤乳原始绘制样品" />
                    <span>原始参考 · 绘制样品</span>
                </div>
                <ArrowRight size={21} className="decom-example-arrow" aria-hidden />
                <div className="decom-example-grid">
                    {content.labels.map((label, index) => (
                        <figure key={label} className="decom-example-slot">
                            <SampleComposition variant={index} label={label} />
                            <figcaption>
                                <span>{String(index + 1).padStart(2, "0")}</span>
                                <strong>{label}</strong>
                            </figcaption>
                        </figure>
                    ))}
                </div>
            </div>
            <p className="decom-example-disclaimer">内置绘制样品展示原图与四种设计方向。实际创作以任务返回为准。</p>
            <Button icon={<ArrowRight size={14} />} disabled={busy} onClick={onUse}>
                试试示例
            </Button>
            <div className="decom-example-tips">
                <span>
                    <Check size={13} aria-hidden />
                    保留真实商品细节
                </span>
                <span>
                    <Check size={13} aria-hidden />
                    按用途控制每张画面
                </span>
                <span>
                    <Check size={13} aria-hidden />
                    结果可继续排版与精修
                </span>
            </div>
        </div>
    );
}
