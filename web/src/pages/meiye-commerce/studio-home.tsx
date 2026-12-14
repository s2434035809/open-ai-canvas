import { useRef } from "react";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { MEIYE_COMMERCE_ROOT_PATH as ROOT } from "@/lib/meiye-commerce-routes";
import { getActiveUserScope } from "@/lib/user-scope";
import { useShopCanvasAssistant } from "@/pages/shop/shop-canvas-assistant";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";
import { commerceTools } from "./studio-branches";
import { CommerceStudioComposer } from "./studio-composer";
import { CommerceStudioLibrary } from "./studio-library";
import "@/styles/studio-subpages-miora.css";

export default function MeiyeCommerceHome() {
    const userId = useUserStore((state) => state.user?.id);
    const videoAvailable = useUserStore((state) => state.features.ecommerceEnabled && state.features.ecommerceVideoEnabled);
    const scope = getActiveUserScope();
    return userId ? <CommerceHome key={scope} scope={scope} videoAvailable={videoAvailable} /> : null;
}

function CommerceHome({ scope, videoAvailable }: { scope: string; videoAvailable: boolean }) {
    const config = useEffectiveConfig();
    const assistant = useShopCanvasAssistant(scope, config);
    const input = useRef<HTMLTextAreaElement>(null);
    function prefill(scene: string, instruction: string) {
        assistant.setBrief({ ...assistant.brief, scene });
        assistant.setDraft(instruction);
        input.current?.focus({ preventScroll: true });
        input.current?.scrollIntoView({ block: "center" });
    }
    return (
        <div className="miora-studio-page creation-scrollbar commerce-studio-home">
            <div className="miora-studio-page-backdrop" aria-hidden="true">
                <video className="miora-studio-hero-media is-light" src="/studio/aklio-hero-ecommerce.mp4" poster="/studio/aklio-hero-ecommerce.jpg" autoPlay loop muted playsInline preload="metadata" disablePictureInPicture />
                <video className="miora-studio-hero-media is-dark" src="/studio/aklio-hero-ecommerce-dark.mp4" poster="/studio/aklio-hero-ecommerce-dark.jpg" autoPlay loop muted playsInline preload="metadata" disablePictureInPicture />
            </div>
            <div className="miora-studio-shell">
                <header className="miora-studio-hero">
                    <div className="miora-studio-hero-copy">
                        <h1 className="miora-studio-title">
                            让灵感变成流量
                            <br />
                            <span className="is-accent">赋能电商增长</span>
                        </h1>
                        <p className="miora-studio-subtitle">聊聊商品和卖点，让电商 Agent 帮你策划主图、详情页{videoAvailable ? "或商品视频" : "与换装方案"}。</p>
                    </div>
                    <CommerceStudioComposer assistant={assistant} input={input} videoAvailable={videoAvailable} />
                    <nav className="miora-studio-quick-row" aria-label="电商创作工具">
                        {commerceTools(videoAvailable).map(({ path, label, description, icon: Icon }) => (
                            <Link key={path} to={`${ROOT}/${path}`} className="miora-studio-quick-card">
                                <span className="miora-studio-quick-thumb">
                                    <Icon size={18} aria-hidden />
                                </span>
                                <span className="miora-studio-quick-copy">
                                    <strong>{path === "detail" ? "主图与详情套餐" : label}</strong>
                                    <span>{description}</span>
                                </span>
                                <ChevronRight className="commerce-studio-quick-arrow" size={14} aria-hidden />
                            </Link>
                        ))}
                    </nav>
                </header>
                <CommerceStudioLibrary scope={scope} disabled={assistant.locked} onScene={(scene) => prefill(scene.label, `帮我策划${scene.label}，${scene.summary}`)} onTemplate={(template) => prefill(template.scene.label, template.instruction)} />
            </div>
        </div>
    );
}
