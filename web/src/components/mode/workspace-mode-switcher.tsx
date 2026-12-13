import { Check, ChevronDown, Film, ShoppingBag, Sparkles } from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useLocation, useNavigate } from "react-router";

import { useUserStore, type FeatureAvailability } from "@/stores/use-user-store";
import { WORKSPACE_MODE_HOME, workspaceModeFromPath, workspaceModeMenuPosition, type WorkspaceMode } from "./workspace-mode";

export const WORKSPACE_MODE_OPTIONS: Array<{ id: WorkspaceMode; label: string; description: string; shortLabel: string; icon: typeof Sparkles }> = [
    { id: "create", label: "创作模式", shortLabel: "创作", description: "对话、画布与通用创作", icon: Sparkles },
    { id: "ecommerce", label: "电商模式", shortLabel: "电商", description: "商品内容与电商工作台", icon: ShoppingBag },
    { id: "drama", label: "短剧模式", shortLabel: "短剧", description: "剧本、分镜与短剧项目", icon: Film },
];

export function workspaceModeOptions(features: Pick<FeatureAvailability, "ecommerceEnabled" | "shortDramaEnabled">) {
    return WORKSPACE_MODE_OPTIONS.map((item) => ({
        ...item,
        disabled: item.id === "ecommerce" ? !features.ecommerceEnabled : item.id === "drama" ? !features.shortDramaEnabled : false,
    }));
}

export function WorkspaceModeSwitcher({ collapsed, onNavigate }: { collapsed: boolean; onNavigate: () => void }) {
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const features = useUserStore((state) => state.features);
    const mode = workspaceModeFromPath(pathname);
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const itemRefs = useRef(new Map<WorkspaceMode, HTMLButtonElement>());
    const [menuPosition, setMenuPosition] = useState<CSSProperties>({});

    const options = useMemo(() => workspaceModeOptions(features), [features.ecommerceEnabled, features.shortDramaEnabled]);

    useEffect(() => {
        if (!open) return;
        const closeOnOutsidePointer = (event: PointerEvent) => {
            const target = event.target as Node;
            if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
        };
        const updateMenuPosition = () => {
            const rect = triggerRef.current?.getBoundingClientRect();
            if (!rect) return;
            const menuRect = menuRef.current?.getBoundingClientRect();
            const position = workspaceModeMenuPosition(rect, menuRect ?? { width: Math.min(268, window.innerWidth - 24), height: 190 }, { width: window.innerWidth, height: window.innerHeight }, collapsed);
            setMenuPosition({ position: "fixed", left: position.left, top: position.top });
        };
        const focusMenuItem = () => {
            const current = options.find((item) => item.id === mode && !item.disabled);
            const target = (current ? itemRefs.current.get(current.id) : undefined) ?? itemRefs.current.get(options.find((item) => !item.disabled)?.id ?? "create");
            target?.focus();
        };
        document.addEventListener("pointerdown", closeOnOutsidePointer);
        window.addEventListener("resize", updateMenuPosition);
        window.addEventListener("scroll", updateMenuPosition, true);
        updateMenuPosition();
        window.requestAnimationFrame(focusMenuItem);
        return () => {
            document.removeEventListener("pointerdown", closeOnOutsidePointer);
            window.removeEventListener("resize", updateMenuPosition);
            window.removeEventListener("scroll", updateMenuPosition, true);
        };
    }, [collapsed, mode, open, options]);

    const closeAndRestoreFocus = () => {
        setOpen(false);
        triggerRef.current?.focus();
    };

    const moveFocus = (current: WorkspaceMode, direction: -1 | 1) => {
        const available = options.filter((item) => !item.disabled);
        if (available.length === 0) return;
        const currentIndex = available.findIndex((item) => item.id === current);
        const nextIndex = currentIndex < 0 ? 0 : (currentIndex + direction + available.length) % available.length;
        itemRefs.current.get(available[nextIndex].id)?.focus();
    };

    const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const current = (event.target as HTMLElement).dataset.mode as WorkspaceMode | undefined;
        if (event.key === "Escape") {
            event.preventDefault();
            closeAndRestoreFocus();
        } else if (event.key === "ArrowDown" && current) {
            event.preventDefault();
            moveFocus(current, 1);
        } else if (event.key === "ArrowUp" && current) {
            event.preventDefault();
            moveFocus(current, -1);
        } else if (event.key === "Home") {
            event.preventDefault();
            const first = options.find((item) => !item.disabled);
            if (first) itemRefs.current.get(first.id)?.focus();
        } else if (event.key === "End") {
            event.preventDefault();
            const last = options.filter((item) => !item.disabled).at(-1);
            if (last) itemRefs.current.get(last.id)?.focus();
        }
    };

    const currentOption = WORKSPACE_MODE_OPTIONS.find((item) => item.id === mode) ?? WORKSPACE_MODE_OPTIONS[0];
    const CurrentIcon = currentOption.icon;
    const currentUnavailable = options.find((item) => item.id === mode)?.disabled ?? false;
    const ariaLabel = `切换工作模式，当前：${currentOption.label}${currentUnavailable ? "，该功能当前不可用" : ""}`;

    return (
        <div ref={rootRef} className="ms-switcher ms-scope" data-align={collapsed ? "rail" : "left"}>
            <button
                ref={triggerRef}
                type="button"
                className={`ms-mode-trigger${collapsed ? " is-compact" : ""}`}
                aria-label={ariaLabel}
                aria-haspopup="menu"
                aria-expanded={open}
                title={ariaLabel}
                onClick={() => setOpen((value) => !value)}
                onKeyDown={(event) => {
                    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                    event.preventDefault();
                    setOpen(true);
                }}
            >
                <CurrentIcon className="ms-mode-trigger-icon" aria-hidden="true" />
                {!collapsed ? <span className="ms-mode-trigger-label">{currentOption.shortLabel}</span> : null}
                <ChevronDown className="ms-mode-trigger-chevron" aria-hidden="true" />
            </button>

            {open
                ? createPortal(
                      <div ref={menuRef} className="ms-switcher-menu" data-align={collapsed ? "rail" : "left"} style={menuPosition} role="menu" aria-label="选择工作模式" onKeyDown={handleMenuKeyDown}>
                          <div className="ms-switcher-menu-title">切换工作模式</div>
                          {options.map((item) => {
                              const Icon = item.icon;
                              const selected = item.id === mode;
                              return (
                                  <button
                                      key={item.id}
                                      ref={(element) => {
                                          if (element) itemRefs.current.set(item.id, element);
                                          else itemRefs.current.delete(item.id);
                                      }}
                                      type="button"
                                      role="menuitemradio"
                                      data-mode={item.id}
                                      aria-checked={selected}
                                      aria-disabled={item.disabled}
                                      disabled={item.disabled}
                                      className={`ms-switcher-item${selected ? " is-active" : ""}`}
                                      onClick={() => {
                                          if (item.disabled) return;
                                          setOpen(false);
                                          onNavigate();
                                          if (!selected) navigate(WORKSPACE_MODE_HOME[item.id]);
                                      }}
                                  >
                                      <span className="ms-switcher-item-icon" aria-hidden="true">
                                          <Icon className="size-4" />
                                      </span>
                                      <span className="ms-switcher-item-text">
                                          <strong>{item.label}</strong>
                                          <small>{item.disabled ? "当前功能未开放" : item.description}</small>
                                      </span>
                                      {selected ? <Check className="ms-switcher-item-check size-4" aria-hidden="true" /> : null}
                                  </button>
                              );
                          })}
                      </div>,
                      document.body,
                  )
                : null}
        </div>
    );
}
