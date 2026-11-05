import { useEffect, useMemo, useState } from "react";
import { modelCapabilityConfigFor } from "@/lib/model-capabilities";
import { refreshSystemChannels } from "@/lib/user-session";
import { getCommerceAgentSetting, type CommerceAgentModelRef, type CommerceAgentSetting } from "@/services/api/ecommerce-knowledge";
import { modelOptionName, resolveModelChannel, selectableModelsByCapability, type AiConfig } from "@/stores/use-config-store";

const hasRef = (ref?: CommerceAgentModelRef | null) => Boolean(ref?.channelModelId || (ref?.channelId && ref?.modelKey) || ref?.logicalModelId);

/** Finds the selectable catalog option that routes to the administrator's model. */
export function matchCommerceAdminModel(config: AiConfig, textModels: string[], ref?: CommerceAgentModelRef | null): string {
    if (!ref || !hasRef(ref)) return "";
    // 后台直连模型可能没有逻辑模型 ID，目录中的稳定标识是 channelModelId。
    // 旧配置只有 channelId + modelKey，因此按明确优先级逐层回退，不能混在一个条件里。
    if (ref.channelModelId) {
        const matched = textModels.find((value) => {
            const channel = resolveModelChannel(config, value);
            return channel.modelCosts?.find((item) => item.model === modelOptionName(value))?.channelModelId === ref.channelModelId;
        });
        if (matched) return matched;
    }
    if (ref.channelId && ref.modelKey) {
        const matched = textModels.find((value) => {
            const channel = resolveModelChannel(config, value);
            return channel.id === ref.channelId && modelOptionName(value) === ref.modelKey;
        });
        if (matched) return matched;
    }
    if (ref.logicalModelId) {
        return textModels.find((value) => {
            const channel = resolveModelChannel(config, value);
            return channel.modelCosts?.find((item) => item.model === modelOptionName(value))?.logicalModelId === ref.logicalModelId;
        }) || "";
    }
    return "";
}

export type CommerceAdminModels = {
    /** Copy, storyboard and image prompts. */
    planningModel: string;
    /** Product recognition and the four style directions. */
    visionModel: string;
    loaded: boolean;
    /** Set when the administrator's choice is not usable from this account. */
    problem: string;
};

/**
 * The ecommerce Agent analysis models are fixed by the administrator; users only
 * choose the image model. When nothing is configured the first text model with
 * image input is used so a fresh deployment still works.
 */
export function useCommerceAdminModels(config: AiConfig): CommerceAdminModels {
    const [setting, setSetting] = useState<CommerceAgentSetting | null>(null);
    const [loadError, setLoadError] = useState("");
    const [catalogRefresh, setCatalogRefresh] = useState<"idle" | "refreshing" | "done" | "failed">("idle");
    useEffect(() => {
        let live = true;
        void getCommerceAgentSetting()
            .then((value) => {
                if (live) setSetting(value);
            })
            .catch(() => {
                if (live) setLoadError("电商 Agent 模型配置读取失败，请刷新页面");
            });
        return () => {
            live = false;
        };
    }, []);
    const textModels = useMemo(() => selectableModelsByCapability(config, "text"), [config]);
    const models = useMemo(() => {
        if (!setting) return { planningModel: "", visionModel: "", loaded: false, problem: loadError };
        const fallback = textModels.find((value) => (modelCapabilityConfigFor(config, value).text?.references.maxImages || 0) > 0) || "";
        const planningModel = hasRef(setting) ? matchCommerceAdminModel(config, textModels, setting) : fallback;
        const visionModel = hasRef(setting.vision) ? matchCommerceAdminModel(config, textModels, setting.vision) : planningModel;
        const problem = !planningModel ? "后台指定的视觉策划模型当前不可用，请联系管理员重新选择" : !visionModel ? "后台指定的商品识图模型当前不可用，请联系管理员重新选择" : "";
        const needsCatalogRefresh = Boolean((hasRef(setting) && !planningModel) || (hasRef(setting.vision) && !visionModel));
        return { planningModel, visionModel, loaded: true, problem, needsCatalogRefresh };
    }, [setting, loadError, config, textModels]);
    const needsCatalogRefresh = "needsCatalogRefresh" in models && models.needsCatalogRefresh;
    useEffect(() => {
        if (!needsCatalogRefresh || catalogRefresh !== "idle") return;
        setCatalogRefresh("refreshing");
        void refreshSystemChannels()
            .then(() => setCatalogRefresh("done"))
            .catch(() => setCatalogRefresh("failed"));
    }, [needsCatalogRefresh, catalogRefresh]);
    return models;
}
