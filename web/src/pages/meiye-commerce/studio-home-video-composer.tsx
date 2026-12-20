import { useEffect, type RefObject } from "react";

import { useEcommerceVideo } from "@/pages/meiye-commerce/video/use-ecommerce-video";
import { useViralPlan } from "@/pages/meiye-commerce/video/use-viral-plan";
import { EcommerceVideoResults } from "@/pages/meiye-commerce/video/video-results";
import { ScriptComposer } from "@/pages/shop/script/script-composer";
import { ScriptProgress } from "@/pages/shop/script/script-progress";
import { scriptFormat } from "@/pages/shop/script-formats";

import "@/pages/meiye-commerce/video/ecommerce-video.css";
import "@/pages/meiye-commerce/video/viral-plan.css";
import "@/pages/shop/script/script.css";

/** 首页「视频」输入框：复用灵犀中枢自由创作组件，草稿、任务与结果只属于首页。 */
export function HomeVideoComposer({ textareaRef }: { textareaRef: RefObject<HTMLTextAreaElement | null> }) {
    const state = useEcommerceVideo({ draftNamespace: "home" });
    const p = useViralPlan(state, true);
    const format = scriptFormat("free");
    useEffect(() => {
        if (state.feature !== "viral") state.setFeature("viral");
    }, [state.feature, state.setFeature]);
    useEffect(() => {
        if (p.options.format === "" && p.options.scene === format.scene) return;
        p.patch({ format: "", scene: format.scene, contentType: format.contentType, filmingMethod: format.filmingMethod, videoStyle: format.videoStyle });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [p.options.format, p.options.scene]);
    return (
        <>
            <ScriptComposer state={state} p={p} format={format} textareaRef={textareaRef} />
            {p.running ? <ScriptProgress p={p} /> : null}
            {p.error || p.project?.error ? <p role="alert">{p.error || p.project?.error}</p> : null}
            {state.projects.length ? <EcommerceVideoResults state={state} /> : null}
        </>
    );
}
