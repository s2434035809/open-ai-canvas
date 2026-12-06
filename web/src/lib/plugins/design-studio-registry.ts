export const DESIGN_STUDIO_PLUGIN_ID = "design-studio";
export const DESIGN_STUDIO_ROOT_PATH = "/plugins/design";
export const ART_BOARD_ROOT_PATH = "/art";

export const DESIGN_STUDIO_MODULES = [
    { id: "chat", label: "AI 对话", path: `${DESIGN_STUDIO_ROOT_PATH}/chat` },
    { id: "audio", label: "音频工坊", path: `${DESIGN_STUDIO_ROOT_PATH}/audio` },
    { id: "ecommerce", label: "电商视觉", path: `${DESIGN_STUDIO_ROOT_PATH}/ecommerce` },
    { id: "enhance", label: "高清增强", path: `${DESIGN_STUDIO_ROOT_PATH}/enhance` },
    { id: "tv", label: "短剧影视", path: `${DESIGN_STUDIO_ROOT_PATH}/tv/drama` },
    { id: "suite", label: "创意套件", path: `${DESIGN_STUDIO_ROOT_PATH}/suite/ai-apps` },
    { id: "layers", label: "图片分层", path: `${DESIGN_STUDIO_ROOT_PATH}/layers` },
] as const;

export type DesignStudioModuleId = (typeof DESIGN_STUDIO_MODULES)[number]["id"];

export function isDesignStudioPath(pathname: string) {
    return pathname === DESIGN_STUDIO_ROOT_PATH || pathname.startsWith(`${DESIGN_STUDIO_ROOT_PATH}/`);
}

export function isArtBoardPath(pathname: string) {
    return pathname === ART_BOARD_ROOT_PATH || pathname.startsWith(`${ART_BOARD_ROOT_PATH}/`);
}

export function isArtCanvasEditorPath(pathname: string) {
    return pathname === `${ART_BOARD_ROOT_PATH}/canvas` || pathname.startsWith(`${ART_BOARD_ROOT_PATH}/canvas/`);
}
