import { ArrowUpRight, Files, Image, Images, LayoutPanelTop, Megaphone, PackageOpen } from "lucide-react";
import { commerceScenes, type CommerceScene } from "./scenes";
import "./landing-examples.css";

export type CommerceLandingTemplate = {
    id: string;
    title: string;
    scene: CommerceScene;
    image: string;
    instruction: string;
    source?: { label: string; url: string };
};

const sceneIcons = [Image, LayoutPanelTop, Images, PackageOpen, Files, Megaphone];
const sceneDescriptions = ["干净背景，清晰呈现商品", "主视觉、场景图，一张搞定", "主图与细节，相互补充", "统一风格，完整展示商品", "连贯讲清卖点与使用场景", "海报、Banner 与推广素材"];

const templates: CommerceLandingTemplate[] = [
    {
        id: "clean-white",
        title: "极简白底主图",
        scene: commerceScenes[0],
        image: "/commerce/examples/diffuser-white-v1.png",
        instruction: "为我上传的商品制作一张纯白背景主图。完整保留商品形状、颜色与细节，居中呈现，保留自然接触阴影，不加文字或未经确认的配件。",
    },
    {
        id: "skincare-editorial",
        title: "护肤品质感大片",
        scene: commerceScenes[1],
        image: "/inspiration-thumbs/haohaoxue/luxury-skincare-ad.webp",
        instruction: "以我上传的商品为主角，制作一张高级护肤品风格的广告主视觉。深色石材与柔和侧光衬托材质，商品清晰完整，一侧留出干净的排版空间。不改商品标签，不添加未经确认的功效。",
        source: { label: "好好学 AI", url: "https://www.haohaoxue.com/prompts/" },
    },
    {
        id: "warm-lifestyle",
        title: "温暖生活场景",
        scene: commerceScenes[2],
        image: "/inspiration-thumbs/haohaoxue/candle-product-mood.webp",
        instruction: "为我上传的商品制作一组两张图片：一张清晰突出商品整体的主图，一张温暖自然的居家使用场景图。使用柔和光线与克制道具，两张图保持一致色调，保留商品真实外观。",
        source: { label: "好好学 AI", url: "https://www.haohaoxue.com/prompts/" },
    },
    {
        id: "sports-campaign",
        title: "运动风格套图",
        scene: commerceScenes[3],
        image: "/inspiration-thumbs/haohaoxue/sneaker-campaign-ad.webp",
        instruction: "为我上传的商品规划一套八张运动风格电商图，包含商品整体、不同角度、材质细节和真实使用场景。以利落构图、动感光线和统一配色建立系列感。只使用我提供的商品信息，不编造性能或品牌文案。",
        source: { label: "好好学 AI", url: "https://www.haohaoxue.com/prompts/" },
    },
    {
        id: "product-detail",
        title: "完整商品详情页",
        scene: commerceScenes[4],
        image: "/inspiration-thumbs/youmind/30563.webp",
        instruction: "根据我上传的商品图与商品资料，规划一套九张连贯的详情图。按商品整体、已确认卖点、使用场景、材质细节和包装逐步展开，统一字体、配色和排版节奏。缺少的规格与功效不要自行补写。",
        source: { label: "Mr.pinecone · YouMind", url: "https://x.com/Mrpinecone888/status/2083738681949802588" },
    },
    {
        id: "colorful-promotion",
        title: "活力撞色推广",
        scene: commerceScenes[5],
        image: "/inspiration-thumbs/haohaoxue/juice-recharge-battery-ad.webp",
        instruction: "为我上传的商品设计一张活力撞色的推广海报。突出商品主体与一个清晰的视觉创意，保留醒目的标题区。标题、价格、优惠和日期仅使用我提供的信息，没有提供的内容留空。",
        source: { label: "好好学 AI", url: "https://www.haohaoxue.com/prompts/" },
    },
];

export function EcommerceLandingExamples({ onScene, onTemplate, disabled }: { onScene: (scene: CommerceScene) => void; onTemplate: (template: CommerceLandingTemplate) => void; disabled: boolean }) {
    return (
        <div className="ecs-landing-examples">
            <section className="ecs-landing-applications" aria-labelledby="ecs-applications-heading">
                <header className="ecs-landing-section-heading">
                    <h2 id="ecs-applications-heading">
                        <span className="ecs-application-desktop-title">为你的商品，找到合适的表达</span>
                        <span className="ecs-application-mobile-title">营销应用 ✦</span>
                    </h2>
                    <p>从一个创作场景开始</p>
                </header>
                <div className="ecs-landing-application-grid">
                    {commerceScenes.map((scene, index) => {
                        const Icon = sceneIcons[index];
                        return (
                            <button key={scene.label} type="button" className="ecs-landing-application" disabled={disabled} onClick={() => onScene(scene)}>
                                <img className="ecs-landing-application-preview" src={templates[index].image} alt="" loading="eager" decoding="async" />
                                <span className="ecs-landing-application-icon">
                                    <Icon size={20} aria-hidden="true" />
                                </span>
                                <strong>{scene.label}</strong>
                                <span>{sceneDescriptions[index]}</span>
                                <ArrowUpRight size={15} className="ecs-landing-application-arrow" aria-hidden="true" />
                            </button>
                        );
                    })}
                </div>
            </section>
            <section className="ecs-landing-templates" aria-labelledby="ecs-templates-heading">
                <header className="ecs-landing-section-heading">
                    <h2 id="ecs-templates-heading">从灵感开始创作</h2>
                    <p>选择参考风格，填入描述后上传你的商品图</p>
                </header>
                <div className="ecs-landing-template-grid">
                    {templates.map((template) => (
                        <article key={template.id} className="ecs-landing-template">
                            <button type="button" className="ecs-landing-template-button" disabled={disabled} onClick={() => onTemplate(template)} aria-label={`使用${template.title}模板`}>
                                <div className="ecs-landing-template-preview">
                                    <img src={template.image} alt={template.title} loading="lazy" decoding="async" />
                                    <span className="ecs-landing-template-type">{template.scene.label}</span>
                                    <span className="ecs-landing-template-use">
                                        使用模板 <ArrowUpRight size={14} aria-hidden="true" />
                                    </span>
                                </div>
                                <strong>{template.title}</strong>
                            </button>
                            {template.source ? (
                                <a className="ecs-landing-template-credit" href={template.source.url} target="_blank" rel="noreferrer">
                                    灵感来源：{template.source.label}
                                    <ArrowUpRight size={11} aria-hidden="true" />
                                </a>
                            ) : (
                                <span className="ecs-landing-template-credit">商品效果示意</span>
                            )}
                        </article>
                    ))}
                </div>
            </section>
        </div>
    );
}
