import { createContext, useContext, useLayoutEffect, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import { SegmentedControl } from "@/components/ui/base/segmented-control/segmented-control";
import { useMediaQuery } from "@/hooks/use-media-query";
import { ShopMediaMode } from "./shop-media-mode";

const ComposerHost = createContext<HTMLDivElement | null>(null);
type CreationView = "create" | "results";
const CreationViewContext = createContext<((view: CreationView) => void) | null>(null);

export function useShopCreationView() {
    const setView = useContext(CreationViewContext);
    if (!setView) throw new Error("商品创作视图需要 ShopCreationDock");
    return setView;
}

/** 桌面左右分栏；手机切换创作与作品，同时保留已填写的草稿。 */
export function ShopCreationDock({ mode, children }: { mode: "image" | "video"; children: ReactNode }) {
    const [host, setHost] = useState<HTMLDivElement | null>(null);
    const [view, setView] = useState<CreationView>("create");
    const mobile = useMediaQuery("(max-width: 760px)");
    const creationHidden = mobile && view !== "create";
    const resultsHidden = mobile && view !== "results";

    return (
        <ComposerHost.Provider value={host}>
            <CreationViewContext.Provider value={setView}>
                <div className="sim-workspace ms-scope" data-view={view}>
                    <div className="sim-mobile-view">
                        <SegmentedControl<CreationView>
                            value={view}
                            onChange={setView}
                            options={[
                                { value: "create", label: "创作" },
                                { value: "results", label: "作品" },
                            ]}
                            ariaLabel="商品工作区"
                            block
                        />
                    </div>
                    <aside className="sim-creation-dock" aria-label="商品创作" inert={creationHidden} aria-hidden={creationHidden || undefined}>
                        <div className="sim-dock-head">
                            <ShopMediaMode value={mode} />
                        </div>
                        <div className="sim-composer-frame" id="shop-creation-input">
                            <div className="sim-composer-host" ref={setHost} />
                        </div>
                    </aside>
                    <div className="sim-results" inert={resultsHidden} aria-hidden={resultsHidden || undefined}>
                        {children}
                    </div>
                </div>
            </CreationViewContext.Provider>
        </ComposerHost.Provider>
    );
}

export function ShopCreationPortal({ children }: { children: ReactNode }) {
    const host = useContext(ComposerHost);
    return host ? createPortal(<div className="sim-composer-content">{children}</div>, host) : null;
}

/** 提示词菜单脱离可滚动的编辑区，避免 @ 引用被紧凑外框裁掉。 */
export function ShopPromptPopup({ anchor, children }: { anchor: RefObject<HTMLElement | null>; children: ReactNode }) {
    const host = useContext(ComposerHost);
    const [position, setPosition] = useState<CSSProperties>({ visibility: "hidden" });
    useLayoutEffect(() => {
        const element = anchor.current;
        if (!host || !element) return;
        const measure = () => {
            const rect = element.getBoundingClientRect();
            const width = Math.min(320, window.innerWidth - 24);
            const above = rect.top > window.innerHeight - rect.bottom;
            setPosition({
                width,
                left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
                ...(above ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 }),
                maxHeight: Math.max(80, Math.min(260, (above ? rect.top : window.innerHeight - rect.bottom) - 20)),
            });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        window.addEventListener("resize", measure);
        window.addEventListener("scroll", measure, true);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", measure);
            window.removeEventListener("scroll", measure, true);
        };
    }, [anchor, host]);
    return host
        ? createPortal(
              <div className="sim-prompt-popup ms-scope" style={position}>
                  {children}
              </div>,
              document.body,
          )
        : children;
}
