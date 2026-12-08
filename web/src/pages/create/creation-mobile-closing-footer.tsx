import { ArrowUp, ArrowUpRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Link } from "react-router";

import { SiteComplianceFooter } from "@/components/layout/site-compliance-footer";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useSkillLibraryAccess } from "@/lib/skill-access";
import { declaredInspirationSources } from "@/lib/inspirations/catalog";
import { workspacePath } from "@/lib/workspace-routes";
import { useEffectiveSkin } from "@/stores/use-appearance-preferences-store";
import { useUserStore } from "@/stores/use-user-store";

type CreationMobileClosingFooterProps = {
    scrollRef: RefObject<HTMLElement | null>;
    condensed: boolean;
    prompt: string;
    onPromptChange: (value: string) => void;
    inputDisabled: boolean;
    submitDisabled: boolean;
    onSubmit: () => void;
    onStart: () => void;
    onOpenHistory: () => void;
    showSources: boolean;
    reducedMotion: boolean;
};

export function CreationMobileClosingFooter({ scrollRef, condensed, prompt, onPromptChange, inputDisabled, submitDisabled, onSubmit, onStart, onOpenHistory, showSources, reducedMotion }: CreationMobileClosingFooterProps) {
    const features = useUserStore((state) => state.features);
    const canUseSkills = useSkillLibraryAccess();
    const mobile = useMediaQuery("(max-width: 767px)");
    const skinId = useEffectiveSkin().id;
    const eligible = mobile && skinId !== "longying-ink" && skinId !== "yunhe-xianguan";
    const sentinelRef = useRef<HTMLDivElement>(null);
    const slotRef = useRef<HTMLDivElement>(null);
    const pillRef = useRef<HTMLFormElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const dockedRef = useRef(false);
    const floatingBottomRef = useRef<number | null>(null);
    const transitionRef = useRef<{ rect: DOMRect; docked: boolean } | null>(null);
    const animationRef = useRef<Animation | null>(null);
    const [docked, setDocked] = useState(false);
    const [expanded, setExpanded] = useState(false);

    useLayoutEffect(() => {
        if (!eligible) {
            transitionRef.current = null;
            floatingBottomRef.current = null;
            dockedRef.current = false;
            setDocked(false);
            setExpanded(false);
            return;
        }
        const sentinel = sentinelRef.current;
        const slot = slotRef.current;
        const pill = pillRef.current;
        const root = scrollRef.current;
        if (!sentinel || !slot || !pill || !root) return;
        let observer: IntersectionObserver | undefined;
        let observerMargin = "";
        const updateDocked = (next: boolean) => {
            if (next === dockedRef.current) return;
            transitionRef.current = pill.classList.contains("is-hidden") ? null : { rect: pill.getBoundingClientRect(), docked: next };
            dockedRef.current = next;
            setDocked(next);
        };
        const measure = () => {
            const rootRect = root.getBoundingClientRect();
            const height = pill.offsetHeight;
            if (!height || !rootRect.height) return;
            // Relative positioning clears bottom; retain the resolved safe-area inset.
            if (pill.classList.contains("is-floating")) {
                const bottom = Number.parseFloat(window.getComputedStyle(pill).bottom);
                if (Number.isFinite(bottom)) floatingBottomRef.current = bottom;
            }
            if (floatingBottomRef.current === null) return;
            const floatingTop = window.innerHeight - floatingBottomRef.current - height;
            const rootMargin = `0px 0px ${Math.min(0, floatingTop - rootRect.bottom)}px 0px`;
            updateDocked(slot.getBoundingClientRect().top <= floatingTop);
            if (rootMargin === observerMargin) return;
            observer?.disconnect();
            observerMargin = rootMargin;
            observer = new IntersectionObserver(([entry]) => updateDocked(entry.boundingClientRect.bottom <= (entry.rootBounds?.bottom ?? floatingTop)), { root, rootMargin, threshold: [0, 1] });
            observer.observe(sentinel);
        };
        let measureFrame = 0;
        const scheduleMeasure = () => {
            if (measureFrame) window.cancelAnimationFrame(measureFrame);
            measureFrame = window.requestAnimationFrame(() => {
                measureFrame = 0;
                measure();
            });
        };
        measure();
        // Expansion animates the actual height, so its docking edge moves too.
        const resizeObserver = new ResizeObserver(measure);
        resizeObserver.observe(pill);
        resizeObserver.observe(root);
        window.addEventListener("resize", measure);
        root.addEventListener("scroll", scheduleMeasure, { passive: true });
        window.addEventListener("scroll", scheduleMeasure, { passive: true });
        root.addEventListener("scrollend", measure);
        window.addEventListener("scrollend", measure);
        return () => {
            observer?.disconnect();
            resizeObserver.disconnect();
            window.removeEventListener("resize", measure);
            root.removeEventListener("scroll", scheduleMeasure);
            window.removeEventListener("scroll", scheduleMeasure);
            root.removeEventListener("scrollend", measure);
            window.removeEventListener("scrollend", measure);
            if (measureFrame) window.cancelAnimationFrame(measureFrame);
        };
    }, [eligible, expanded, scrollRef]);

    useLayoutEffect(() => {
        animationRef.current?.cancel();
        animationRef.current = null;
        const pending = transitionRef.current;
        const pill = pillRef.current;
        if (!pending || pending.docked !== docked) return;
        transitionRef.current = null;
        if (!eligible || reducedMotion || !pill || pill.classList.contains("is-hidden")) return;
        const rect = pill.getBoundingClientRect();
        const x = pending.rect.left - rect.left;
        const y = pending.rect.top - rect.top;
        if (!x && !y) return;
        // Individual translate preserves the floating pill's horizontal centering.
        const animation = pill.animate([{ translate: `${x}px ${y}px` }, { translate: "0px 0px" }], { duration: 220, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
        animationRef.current = animation;
        return () => animation.cancel();
    }, [docked, eligible, reducedMotion]);

    useEffect(() => {
        if (!condensed) setExpanded(false);
    }, [condensed]);

    useEffect(() => {
        if (!expanded) return;
        inputRef.current?.focus({ preventScroll: true });
        const handleOutside = (event: PointerEvent) => {
            if (event.target instanceof Node && !pillRef.current?.contains(event.target)) setExpanded(false);
        };
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                setExpanded(false);
                window.requestAnimationFrame(() => pillRef.current?.querySelector<HTMLButtonElement>(".creation-mobile-pill-open")?.focus({ preventScroll: true }));
            }
        };
        document.addEventListener("pointerdown", handleOutside);
        document.addEventListener("keydown", handleEscape);
        return () => {
            document.removeEventListener("pointerdown", handleOutside);
            document.removeEventListener("keydown", handleEscape);
        };
    }, [expanded]);

    const scrollToTop = () => scrollRef.current?.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });

    return (
        <div className="creation-mobile-ending">
            <section className="creation-mobile-closing" aria-labelledby="creation-mobile-closing-title">
                <img src="/logo-aklio-owl.png" alt="" width={88} height={88} loading="lazy" />
                <h2 id="creation-mobile-closing-title">开始用 Aklio 创作</h2>
                <p>
                    用图片、视频与画布等多种形式，
                    <br />
                    把你的想法变成现实。
                </p>
                <button type="button" className="creation-mobile-start" onClick={onStart}>
                    即刻开始
                    <ArrowUpRight aria-hidden="true" />
                </button>
            </section>
            <div ref={sentinelRef} className="creation-mobile-dock-sentinel" aria-hidden="true" />
            <div ref={slotRef} className={`creation-mobile-dock-slot${expanded ? " is-expanded" : ""}`}>
                <form
                    ref={pillRef}
                    className={`creation-mobile-input-pill${docked ? " is-docked" : " is-floating"}${expanded ? " is-expanded" : ""}${!condensed && !docked ? " is-hidden" : ""}`}
                    aria-label="快捷创作"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (inputDisabled || submitDisabled) return;
                        setExpanded(false);
                        onSubmit();
                    }}
                >
                    <button type="button" className="creation-mobile-pill-open" aria-label="展开快捷创作输入框" aria-expanded={expanded} onClick={() => setExpanded(true)} disabled={inputDisabled}>
                        <span className="creation-mobile-pill-hint" aria-hidden="true">
                            Tab
                        </span>
                        <span>{prompt || "把你的想法变成现实"}</span>
                    </button>
                    {expanded ? <textarea ref={inputRef} aria-label="快捷创作想法" placeholder="描述你想创作的画面或故事…" value={prompt} onInput={(event) => onPromptChange(event.currentTarget.value)} disabled={inputDisabled} rows={3} /> : null}
                    <div className="creation-mobile-pill-actions">
                        {expanded ? <span>你的下一个灵感，从这里开始</span> : null}
                        <button
                            type={expanded ? "submit" : "button"}
                            className="creation-mobile-pill-send"
                            aria-label={expanded ? "提交创作" : "展开创作输入"}
                            disabled={expanded ? submitDisabled : inputDisabled}
                            onClick={expanded ? undefined : () => setExpanded(true)}
                        >
                            <ArrowUp aria-hidden="true" />
                        </button>
                    </div>
                </form>
            </div>
            <div className="creation-mobile-footer">
                <nav className="creation-mobile-footer-links" aria-label="创作与帮助">
                    <div>
                        <h3>创作工具</h3>
                        <Link to={workspacePath("/canvas")}>自由画布</Link>
                        {features.shortDramaEnabled ? <Link to={workspacePath("/projects")}>短剧制作</Link> : null}
                        <Link to={workspacePath("/art")}>创意画板</Link>
                        {features.ecommerceEnabled ? <Link to={workspacePath("/ecommerce")}>电商 Agent</Link> : null}
                        {canUseSkills ? <Link to={workspacePath("/skills")}>技能市场</Link> : null}
                    </div>
                    <div>
                        <h3>我的与帮助</h3>
                        <Link to={workspacePath("/assets")}>资产库</Link>
                        <button type="button" onClick={onOpenHistory}>
                            创作历史
                        </button>
                        <Link to={workspacePath("/settings")}>账户设置</Link>
                        {showSources ? (
                            <details className="creation-mobile-attribution">
                                <summary>素材来源</summary>
                                {declaredInspirationSources().map((source) => (
                                    <p key={source.name ?? source.label}>
                                        {source.notice}
                                        {source.repository ? (
                                            <a href={source.repository} target="_blank" rel="noreferrer">
                                                {source.name} · {source.license}
                                                <ArrowUpRight aria-hidden="true" />
                                            </a>
                                        ) : null}
                                    </p>
                                ))}
                            </details>
                        ) : null}
                    </div>
                </nav>
                <button type="button" className="creation-mobile-back-top" onClick={scrollToTop} aria-label="回到顶部">
                    <ArrowUp aria-hidden="true" />
                </button>
                <SiteComplianceFooter className="creation-mobile-compliance" />
            </div>
        </div>
    );
}
