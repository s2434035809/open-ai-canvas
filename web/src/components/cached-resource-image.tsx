import { useEffect, useRef, useState, type ImgHTMLAttributes, type ReactNode } from "react";

import { getResourceAccess, getResourceBlob, resolveResourceAccessURL, resourceIdFromStorageKey, subscribeResourceAccessUpdates, type ResourceAccessVariant } from "@/services/api/resources";
import { getActiveUserScope } from "@/lib/user-scope";
import { ApiError } from "@/services/api/request";
import { resolveImageUrl } from "@/services/image-storage";
import { prepareCanvasImage } from "@/services/canvas-image-loader";

type CachedResourceImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
    storageKey?: string;
    src?: string;
    fallback?: ReactNode;
    loadingFallback?: ReactNode;
    eager?: boolean;
    variant?: ResourceAccessVariant;
};

/**
 * 远程资源优先使用 OSS/CDN 授权地址；浏览器无法读取时才临时使用
 * 鉴权 Blob URL 展示，且不写回节点或素材数据。
 */
export function CachedResourceImage({ storageKey, src = "", fallback = null, loadingFallback = fallback, eager = false, variant = "original", onError, ...props }: CachedResourceImageProps) {
    const resourceId = resourceIdFromStorageKey(storageKey);
    const remoteResource = Boolean(resourceId);
    const localImageResource = Boolean(storageKey && storageKey.startsWith("image:"));
    const scope = getActiveUserScope();
    const identity = `${scope}:${resourceId || storageKey || src}`;
    const targetRef = useRef<HTMLSpanElement>(null);
    const [nearViewport, setNearViewport] = useState(eager || !remoteResource);
    const [displayed, setDisplayed] = useState<{ identity: string; src: string } | null>(null);
    const displayedRef = useRef(displayed);
    displayedRef.current = displayed;
    const [failedIdentity, setFailedIdentity] = useState("");
    const [expiredIdentity, setExpiredIdentity] = useState("");
    const [accessRevision, setAccessRevision] = useState(0);
    const ownedBlobURLs = useRef(new Set<string>());
    const cachedSrc = displayed?.identity === identity ? displayed.src : "";

    useEffect(() => () => {
        for (const url of ownedBlobURLs.current) URL.revokeObjectURL(url);
        ownedBlobURLs.current.clear();
    }, []);

    useEffect(() => subscribeResourceAccessUpdates((id) => {
        if (id === resourceId && scope === getActiveUserScope()) setAccessRevision((value) => value + 1);
    }), [resourceId, scope]);

    useEffect(() => {
        if (!remoteResource || eager) {
            setNearViewport(true);
            return;
        }
        const image = targetRef.current;
        if (!image || typeof IntersectionObserver === "undefined") {
            setNearViewport(true);
            return;
        }
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setNearViewport(true);
                    observer.disconnect();
                }
            },
            { rootMargin: "240px" },
        );
        observer.observe(image);
        return () => observer.disconnect();
    }, [eager, remoteResource]);

    useEffect(() => {
        if (remoteResource && !nearViewport) return;
        const controller = new AbortController();
        let cancelled = false;
        const isCurrent = () => !cancelled && !controller.signal.aborted && getActiveUserScope() === scope;
        const load = async () => {
            let candidate = src;
            let fallbackBlobURL = "";
            try {
                if (remoteResource && resourceId) {
                    const access = await getResourceAccess(storageKey, "display", variant);
                    candidate = resolveResourceAccessURL(access.url);
                } else if (localImageResource && storageKey) {
                    candidate = (await resolveImageUrl(storageKey, src)) || src;
                }
                if (!candidate) throw new Error("图片地址为空");
                await prepareCanvasImage(candidate, controller.signal);
            } catch (error) {
                if (remoteResource && storageKey && !(error instanceof ApiError && error.reason === "resource_expired")) {
                    try {
                        const blob = await getResourceBlob(storageKey, { signal: controller.signal, variant: "original", purpose: "browser-process" });
                        if (!blob) throw error;
                        fallbackBlobURL = URL.createObjectURL(blob);
                        await prepareCanvasImage(fallbackBlobURL, controller.signal);
                        candidate = fallbackBlobURL;
                    } catch (fallbackError) {
                        if (fallbackBlobURL) URL.revokeObjectURL(fallbackBlobURL);
                        throw fallbackError;
                    }
                } else if (variant === "thumbnail" && remoteResource && storageKey && !(error instanceof ApiError && error.reason === "resource_expired")) {
                    const access = await getResourceAccess(storageKey, "display", "original");
                    candidate = resolveResourceAccessURL(access.url);
                    await prepareCanvasImage(candidate, controller.signal);
                } else if (candidate !== src && src) {
                    await prepareCanvasImage(src, controller.signal);
                    candidate = src;
                } else {
                    throw error;
                }
            }
            if (isCurrent()) {
                if (displayedRef.current?.src.startsWith("blob:")) {
                    URL.revokeObjectURL(displayedRef.current.src);
                    ownedBlobURLs.current.delete(displayedRef.current.src);
                }
                if (fallbackBlobURL) ownedBlobURLs.current.add(fallbackBlobURL);
                setDisplayed({ identity, src: candidate });
                setFailedIdentity("");
            } else if (fallbackBlobURL) {
                URL.revokeObjectURL(fallbackBlobURL);
            }
        };
        void load().catch((error) => {
            if (isCurrent() && error instanceof ApiError && error.reason === "resource_expired") {
                setDisplayed(null);
                setExpiredIdentity(identity);
            }
            if (isCurrent() && displayedRef.current?.identity !== identity) setFailedIdentity(identity);
        });
        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [accessRevision, identity, localImageResource, nearViewport, remoteResource, resourceId, scope, src, storageKey, variant]);

    const handleImgError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
        if (localImageResource && storageKey && cachedSrc.startsWith("blob:")) {
            void resolveImageUrl(storageKey)
                .then((url) => {
                    if (url && url !== cachedSrc) {
                        const controller = new AbortController();
                        void prepareCanvasImage(url, controller.signal).then(() => setDisplayed({ identity, src: url })).catch(() => {
                            setFailedIdentity(identity);
                            onError?.(e);
                        });
                        return;
                    }
                    setFailedIdentity(identity);
                    onError?.(e);
                })
                .catch(() => {
                    setFailedIdentity(identity);
                    onError?.(e);
                });
            return;
        }
        setFailedIdentity(identity);
        onError?.(e);
    };

    if (expiredIdentity === identity) return <span className="cached-resource-image-shell" role="status" title="媒体已按保留策略清理，对话与画布记录仍保留">媒体已清理</span>;
    if (failedIdentity === identity && fallback) return <>{fallback}</>;
    if (!remoteResource) return <img {...props} src={cachedSrc || undefined} onError={handleImgError} />;
    return (
        <span ref={targetRef} className="cached-resource-image-shell">
            {cachedSrc ? <img {...props} src={cachedSrc} onError={handleImgError} /> : failedIdentity === identity ? fallback : loadingFallback}
        </span>
    );
}
