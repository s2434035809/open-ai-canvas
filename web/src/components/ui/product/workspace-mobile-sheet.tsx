import { useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import { Popover, type PopoverProps } from "antd";
import { X } from "lucide-react";
import { useMediaQuery } from "@/hooks/use-media-query";
import { AppDrawer } from "@/components/ui/product/app-drawer";
import { useEffectiveSkin } from "@/stores/use-appearance-preferences-store";
import "./workspace-mobile-sheet.css";

export function useWorkspaceMobileSheet(enabled: boolean, anchorRef: RefObject<HTMLElement | null>) {
    const mobile = useMediaQuery("(max-width: 767px)");
    const skinId = useEffectiveSkin().id;
    const eligible = enabled && mobile && skinId !== "longying-ink" && skinId !== "yunhe-xianguan";
    const [container, setContainer] = useState<HTMLElement | null>(null);

    useLayoutEffect(() => {
        const anchor = anchorRef.current;
        const workspace = eligible && anchor ? anchor.closest<HTMLElement>(".app-product-workspace") : null;
        setContainer(workspace);
    }, [anchorRef, eligible]);

    return eligible ? container : null;
}

export function WorkspaceMobileSheet({ container, open, onClose, title, children }: { container: HTMLElement; open: boolean; onClose: () => void; title: string; children: ReactNode }) {
    return (
        <AppDrawer
            open={open}
            onClose={onClose}
            placement="bottom"
            size="auto"
            push={false}
            flush
            title={title}
            closable={{ placement: "end" }}
            closeIcon={<X size={20} aria-hidden="true" />}
            rootClassName="workspace-mobile-sheet-root"
            className="workspace-mobile-sheet"
            classNames={{
                mask: "workspace-mobile-sheet-mask",
                header: "workspace-mobile-sheet-header",
                title: "workspace-mobile-sheet-title",
                close: "workspace-mobile-sheet-close",
                section: "workspace-mobile-sheet-surface",
                body: "workspace-mobile-sheet-body",
            }}
            getContainer={() => container}
            styles={{ root: { position: "fixed" }, wrapper: { height: "auto", maxHeight: "78dvh" } }}
        >
            <div className="workspace-mobile-sheet-scroll">{children}</div>
        </AppDrawer>
    );
}

export function WorkspaceResponsivePanel({ container, open, onClose, title, children }: { container: HTMLElement | null; open: boolean; onClose: () => void; title: string; children: ReactNode }) {
    if (container)
        return (
            <WorkspaceMobileSheet container={container} open={open} onClose={onClose} title={title}>
                {children}
            </WorkspaceMobileSheet>
        );
    return open ? children : null;
}

type WorkspaceResponsivePopoverProps = Omit<PopoverProps, "children" | "content" | "open" | "onOpenChange"> & {
    mobileSheet: boolean;
    sheetTitle: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    content: ReactNode;
    children: ReactElement;
};

export function WorkspaceResponsivePopover({ mobileSheet, sheetTitle, open, onOpenChange, children, content, ...props }: WorkspaceResponsivePopoverProps) {
    const anchorRef = useRef<HTMLSpanElement>(null);
    const container = useWorkspaceMobileSheet(mobileSheet, anchorRef);

    return (
        <>
            <span
                ref={anchorRef}
                className="workspace-responsive-popover-anchor"
                style={{ display: "contents" }}
                onClick={
                    container
                        ? (event) => {
                              if (event.target instanceof Node && anchorRef.current?.contains(event.target)) onOpenChange(!open);
                          }
                        : undefined
                }
            >
                <Popover {...props} open={open && !container} onOpenChange={onOpenChange} trigger={container ? [] : props.trigger} content={content}>
                    {children}
                </Popover>
            </span>
            {container ? (
                <WorkspaceMobileSheet container={container} open={open} onClose={() => onOpenChange(false)} title={sheetTitle}>
                    {content}
                </WorkspaceMobileSheet>
            ) : null}
        </>
    );
}
