import { apiBaseURL, http, type HttpRequestConfig } from "@/services/api/request";

export type MediaParseKind = "image" | "video" | "audio";

export type MediaParseItem = {
    url: string;
    kind: MediaParseKind;
    title?: string;
    mimeType?: string;
    sizeBytes?: number;
    quality?: string;
    filename: string;
};

export type MediaParseResult = {
    sourceUrl: string;
    title: string;
    coverUrl?: string;
    author?: string;
    platform: string;
    parserSource: "direct" | "html" | "external";
    items: MediaParseItem[];
};

export function parsePublicMediaUrl(url: string, config?: HttpRequestConfig) {
    return http.post<MediaParseResult>("/media-tools/parse", { url }, config);
}

export function buildMediaProxyUrl(targetUrl: string, filename?: string, asDownload = false) {
    const base = apiBaseURL.replace(/\/+$/, "");
    const params = new URLSearchParams({ url: targetUrl });
    if (filename) params.set("filename", filename);
    if (asDownload) params.set("download", "1");
    return `${base}/media-tools/proxy?${params.toString()}`;
}

export async function fetchProxiedMediaBlob(targetUrl: string, filename?: string, signal?: AbortSignal): Promise<{ blob: Blob; filename: string; contentType: string }> {
    const proxyUrl = buildMediaProxyUrl(targetUrl, filename, false);
    const response = await fetch(proxyUrl, {
        method: "GET",
        credentials: "include",
        signal,
    });
    if (!response.ok) {
        let errText = `拉取媒体失败（HTTP ${response.status}）`;
        try {
            const payload = (await response.json()) as { msg?: string };
            if (payload?.msg) errText = payload.msg;
        } catch {
            // ignore non-json error bodies
        }
        throw new Error(errText);
    }
    const blob = await response.blob();
    const contentType = response.headers.get("content-type") || blob.type || "application/octet-stream";
    return { blob, filename: filename || "media", contentType };
}

export type LayerDecomposeCapabilities = {
    falConfigured: boolean;
    falChannelName?: string;
    falModels: string[];
    wavespeedConfigured: boolean;
};

export type DecomposedLayerImage = {
    name: string;
    dataUrl: string;
    width?: number;
    height?: number;
    contentType: string;
};

export type LayerDecomposeResult = {
    provider: string;
    model: string;
    layers: DecomposedLayerImage[];
};

export function getLayerDecomposeCapabilities(config?: HttpRequestConfig) {
    return http.get<LayerDecomposeCapabilities>("/media-tools/decompose-capabilities", config);
}

export function decomposeImageLayersFal(
    payload: {
        imageDataUrl: string;
        model: string;
        prompt?: string;
        numLayers?: number;
        falApiKey?: string;
        falBaseUrl?: string;
    },
    config?: HttpRequestConfig,
) {
    return http.post<LayerDecomposeResult>("/media-tools/decompose-layers", payload, {
        timeout: 130_000,
        ...config,
    });
}
