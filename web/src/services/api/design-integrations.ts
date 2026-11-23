import { apiBaseURL, compactApiParams, http } from "@/services/api/request";

/** Pinterest 图片在后端代理前后的标准化 Pin 字段。 */
export type PinterestPinItem = {
    id: string;
    title: string;
    description: string;
    dominantColor: string;
    width: number;
    height: number;
    imageUrl: string;
    thumbUrl: string;
    proxyImageUrl: string;
    proxyThumbUrl: string;
    pinUrl: string;
    author: string;
};

export type PinterestSearchResult = {
    items: PinterestPinItem[];
    bookmark: string;
    query: string;
};

export type PinterestBoardResult = {
    items: PinterestPinItem[];
    sourceType: "user" | "board" | "pin";
    title: string;
    handle: string;
};

export type ClippedWebpageImage = {
    url: string;
    proxyUrl: string;
    alt: string;
};

export type ClippedWebpageResult = {
    url: string;
    title: string;
    description: string;
    siteName: string;
    favicon: string;
    coverUrl: string;
    proxyCoverUrl: string;
    images: ClippedWebpageImage[];
};

/**
 * 搜索 Pinterest Pin。参数通过项目统一的 http 客户端发送，沿用当前账号会话、
 * API base URL、错误解包和账号切换取消机制。
 */
export function searchPinterestPins(query: string, bookmark?: string, limit?: number) {
    return http
        .get<PinterestSearchResult>("/design/pinterest/search", {
            params: compactApiParams({ q: query, bookmark, limit }),
        })
        .then((result) => ({ ...result, items: result.items.map(withResolvedPinProxyURLs) }));
}

export function fetchPinterestBoard(input: string) {
    return http
        .get<PinterestBoardResult>("/design/pinterest/board", {
            params: { input },
        })
        .then((result) => ({ ...result, items: result.items.map(withResolvedPinProxyURLs) }));
}

export function clipWebpage(url: string) {
    return http.post<ClippedWebpageResult>("/design/clipper/fetch", { url }).then((result) => ({
        ...result,
        proxyCoverUrl: result.coverUrl ? designMediaProxyUrl(result.coverUrl) : "",
        images: result.images.map((image) => ({
            ...image,
            proxyUrl: image.url ? designMediaProxyUrl(image.url) : "",
        })),
    }));
}

function withResolvedPinProxyURLs(pin: PinterestPinItem): PinterestPinItem {
    return {
        ...pin,
        proxyImageUrl: pin.imageUrl ? designMediaProxyUrl(pin.imageUrl) : "",
        proxyThumbUrl: pin.thumbUrl ? designMediaProxyUrl(pin.thumbUrl) : "",
    };
}

/**
 * 图片代理由登录态浏览器通过 Cookie 加载；不把 Bearer 凭据或会话 token 放入 URL。
 * 响应里的代理路径在上面重建为当前配置的 API base，避免独立后端部署时误请求前端域名。
 */
export function designMediaProxyUrl(rawUrl: string) {
    const base = String(apiBaseURL).replace(/\/+$/, "");
    return `${base}/design/media-proxy?url=${encodeURIComponent(rawUrl)}`;
}
