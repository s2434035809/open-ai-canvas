export const DESIGN_DOCUMENTS_CHANGED_EVENT = "design-studio:documents-changed";

// 模块级监听集合：同一页面内的工程列表、侧栏历史互相通知，不依赖全局 EventTarget/Event realm。
const listeners = new Set<() => void>();

export function emitDesignDocumentsChanged(): void {
    for (const listener of [...listeners]) listener();
}

export function onDesignDocumentsChanged(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
