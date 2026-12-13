import type { ReactNode } from "react";

import { WorkbenchPage, type WorkbenchComposerParts } from "@/pages/shop/workbench/image-workbench-page";
import { ShopCreationPortal, useShopCreationView } from "./shop-creation-dock";
import "./shop-video-generation.css";

/** 普通生视频复用工作台的上传、模型能力、报价、提交和任务恢复。 */
export function ShopVideoGeneration({ active }: { active: boolean; kindPicker: ReactNode }) {
    const setCreationView = useShopCreationView();
    const composer = ({ inputs, settings, footer, onPaste }: WorkbenchComposerParts) =>
        active ? (
            <ShopCreationPortal>
                <div className="svg-composer wb-shell shop-video-composer" onPasteCapture={onPaste}>
                    <div className="svg-inputs">
                        {inputs}
                        <div className="svg-settings wb-shell">{settings}</div>
                    </div>
                    <div className="svg-toolbar">{footer}</div>
                </div>
            </ShopCreationPortal>
        ) : null;

    return (
        <div className="svg-workspace" hidden={!active}>
            <WorkbenchPage kind="video" renderComposer={composer} galleryPresentation="timeline" modelPickerPresentation="inline" onSubmitSuccess={() => setCreationView("results")} />
        </div>
    );
}
