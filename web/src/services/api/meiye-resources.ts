import { isResourceUrl, resourceFileUrl, resourceStorageKey, type ResourceAccessVariant } from "./resources";

export * from "./resources";

export function resourceVariantUrl(id: string, variant: ResourceAccessVariant) {
    return `${resourceFileUrl(id)}?variant=${encodeURIComponent(variant)}`;
}

export function resourceStorageKeyFromUrl(url?: string) {
    if (!isResourceUrl(url)) return "";
    const path = (url || "").split(/[?#]/, 1)[0];
    const id = path.slice(path.lastIndexOf("/resources/") + "/resources/".length, -"/file".length);
    try {
        return id ? resourceStorageKey(decodeURIComponent(id)) : "";
    } catch {
        return "";
    }
}
