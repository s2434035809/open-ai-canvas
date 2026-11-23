const root = "/plugins/design";

export type CraftTool = "craft-ppt" | "craft-word" | "craft-excel" | "craft-pdf";
export type CraftExternalTool = "craft-cad" | "craft-indesign" | "craft-after-effects";
type CraftToolEntry = { id: string; label: string; mark: string };
type CraftHost =
    (CraftToolEntry & { kind: "editor"; id: CraftTool }) | (CraftToolEntry & { kind: "link"; href: string }) | (CraftToolEntry & { kind: "external"; id: CraftExternalTool; extensions: readonly string[]; alternative: string; alternativeLabel: string });

/** Trusted host extensions register a same-origin app using the file-bridge contract. */
export type CraftExternalRuntime = {
    label: string;
    path: `/${string}`;
    fileBridgeVersion: 1;
};

export const CraftHostRegistry = {
    "craft-photoshop": { id: "craft-photoshop", label: "Photoshop", mark: "Ps", kind: "link", href: `${root}/art` },
    "craft-ppt": { id: "craft-ppt", label: "PPT 演示", mark: "P", kind: "editor" },
    "craft-figma": { id: "craft-figma", label: "Figma", mark: "Fi", kind: "link", href: `${root}/art` },
    "craft-word": { id: "craft-word", label: "Word 文档", mark: "W", kind: "editor" },
    "craft-excel": { id: "craft-excel", label: "Excel 表格", mark: "X", kind: "editor" },
    "craft-pdf": { id: "craft-pdf", label: "PDF 批注", mark: "PDF", kind: "editor" },
    "craft-lightroom": { id: "craft-lightroom", label: "Lightroom", mark: "Lr", kind: "link", href: `${root}/suite/color` },
    "craft-illustrator": { id: "craft-illustrator", label: "Illustrator", mark: "Ai", kind: "link", href: `${root}/art` },
    "craft-premiere": { id: "craft-premiere", label: "Premiere", mark: "Pr", kind: "link", href: `${root}/tv/clip` },
    "craft-audition": { id: "craft-audition", label: "Audition", mark: "Au", kind: "link", href: `${root}/audio/studio` },
    "craft-cad": { id: "craft-cad", label: "CAD", mark: "Cd", kind: "external", extensions: [".dwg", ".dxf"], alternative: `${root}/art`, alternativeLabel: "打开创意画板" },
    "craft-indesign": { id: "craft-indesign", label: "InDesign", mark: "Id", kind: "external", extensions: [".indd", ".idml"], alternative: `${root}/suite/craft-word`, alternativeLabel: "打开 Word 文档" },
    "craft-after-effects": { id: "craft-after-effects", label: "After Effects", mark: "Ae", kind: "external", extensions: [".aep", ".aepx"], alternative: `${root}/tv/clip`, alternativeLabel: "打开智能剪辑" },
} as const satisfies Record<string, CraftHost>;

export const CRAFT_HOSTS: readonly CraftHost[] = Object.values(CraftHostRegistry);
const runtimeSlots: Partial<Record<CraftExternalTool, CraftExternalRuntime>> = {};

export function registerCraftRuntime(tool: CraftExternalTool, runtime: CraftExternalRuntime) {
    if (runtime.fileBridgeVersion !== 1 || !/^\/(?![/\\])[^\\\s]*$/.test(runtime.path)) throw new Error("Craft 扩展必须提供同源入口和受支持的文件桥版本。");
    runtimeSlots[tool] = runtime;
    return () => {
        if (runtimeSlots[tool] === runtime) delete runtimeSlots[tool];
    };
}

export function craftRuntime(tool: CraftExternalTool) {
    return runtimeSlots[tool];
}

export function resolveCraftHost(slug: string | undefined): CraftHost | undefined {
    return slug && Object.hasOwn(CraftHostRegistry, slug) ? CraftHostRegistry[slug as keyof typeof CraftHostRegistry] : undefined;
}
