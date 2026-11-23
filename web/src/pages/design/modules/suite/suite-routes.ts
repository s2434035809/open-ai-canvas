import { resolveCraftHost } from "./craft/craft-host-registry";
import { ONLINE_TOOLS } from "./suite-catalog";

export function resolveDesignSuiteRoute(toolSlug: string | undefined, itemId?: string) {
    if (ONLINE_TOOLS.some((tool) => tool === toolSlug)) return { tool: toolSlug!, itemId, href: undefined };
    const craft = resolveCraftHost(toolSlug);
    if (craft) return { tool: craft.id, itemId, href: undefined };
    return { tool: "ai-apps", itemId: undefined, href: "/plugins/design/suite/ai-apps" };
}
