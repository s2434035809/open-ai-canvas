import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

export type CommerceLandingPanel = "scene" | "product" | "phrases" | "settings" | "creative";

export function commerceLandingPanelForField(field: string): CommerceLandingPanel {
    if (field === "scene" || field === "material") return "scene";
    if (field === "photos" || field === "name" || field === "layout") return "product";
    return "settings";
}

export function CommerceLandingHero() {
    return (
        <>
            <div className="meiye-commerce-landing-backdrop" aria-hidden="true">
                <video className="meiye-commerce-landing-media is-light" src="/studio/aklio-hero-ecommerce.mp4" poster="/studio/aklio-hero-ecommerce.jpg" autoPlay loop muted playsInline preload="metadata" disablePictureInPicture />
                <video className="meiye-commerce-landing-media is-dark" src="/studio/aklio-hero-ecommerce-dark.mp4" poster="/studio/aklio-hero-ecommerce-dark.jpg" autoPlay loop muted playsInline preload="metadata" disablePictureInPicture />
            </div>
            <header className="meiye-commerce-landing-intro">
                <h1>
                    让灵感变成流量
                    <br />
                    <span>赋能电商增长</span>
                </h1>
                <p>将你的商品图一站式转化为高转化主图、详情页、社媒种草与大促营销物料。</p>
            </header>
        </>
    );
}

export function CommerceLandingOptions({ idPrefix, active, onChange, hasPhrases, disabled }: { idPrefix: string; active: CommerceLandingPanel | null; onChange: (panel: CommerceLandingPanel | null) => void; hasPhrases: boolean; disabled?: boolean }) {
    const panels: Array<{ key: CommerceLandingPanel; label: string }> = [
        { key: "scene", label: "创作场景" },
        { key: "product", label: "商品信息与参考" },
        ...(hasPhrases ? [{ key: "phrases" as const, label: "描述短语" }] : []),
        { key: "settings", label: "生成设置" },
        { key: "creative", label: "文案与视觉" },
    ];
    return (
        <div className="meiye-commerce-landing-options" role="group" aria-label="创作配置项">
            {panels.map(({ key, label }) => (
                <button key={key} id={`${idPrefix}-${key}-toggle`} type="button" className={`meiye-commerce-landing-option${active === key ? " is-open" : ""}`} aria-expanded={active === key} aria-controls={`${idPrefix}-${key}`} disabled={disabled} onClick={() => onChange(active === key ? null : key)}>
                    <span>{label}</span>
                    <ChevronDown size={14} aria-hidden="true" />
                </button>
            ))}
        </div>
    );
}

export type CommerceLandingDisclosure = { id: string; labelledBy: string; open: boolean };

export function CommerceLandingSection({ id, labelledBy, title, hint, open, field, invalid, children }: CommerceLandingDisclosure & { title: string; hint?: string; field?: string; invalid?: boolean; children: ReactNode }) {
    return (
        <section id={id} className="ecs-block meiye-commerce-landing-section" aria-labelledby={labelledBy} data-required-field={field} data-invalid={invalid} tabIndex={field ? -1 : undefined} hidden={!open}>
            <header>
                <h3>{title}</h3>
                {hint ? <span>{hint}</span> : null}
            </header>
            {children}
        </section>
    );
}
