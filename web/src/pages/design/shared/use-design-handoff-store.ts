import { create } from "zustand";

import type { DesignSubModule } from "./capabilities";

export type DesignHandoffTarget = "art" | "enhance" | "layers" | "suite/color" | "tv";
export type DesignHandoffKind = "image" | "video" | "audio" | "layers";

export type DesignHandoffLayer = {
    id?: string;
    name?: string;
    dataUrl?: string;
    url?: string;
    storageKey?: string;
    width?: number;
    height?: number;
    metadata?: Record<string, unknown>;
};

/** A small, serialisable envelope used when one design module opens another. */
export type DesignHandoffItem = {
    id?: string;
    kind: DesignHandoffKind;
    name?: string;
    dataUrl?: string;
    url?: string;
    storageKey?: string;
    file?: File;
    width?: number;
    height?: number;
    mimeType?: string;
    layers?: DesignHandoffLayer[];
    metadata?: Record<string, unknown>;
};

export type DesignHandoffBatch = {
    target: DesignHandoffTarget;
    items: DesignHandoffItem[];
    source: DesignSubModule;
    createdAt: number;
};

type HandoffState = {
    pending: Partial<Record<DesignHandoffTarget, DesignHandoffBatch[]>>;
    send: {
        (target: DesignHandoffTarget, items: DesignHandoffItem[], source: DesignSubModule): void;
        (input: Omit<DesignHandoffBatch, "createdAt">): void;
    };
    consume: (target: DesignHandoffTarget) => DesignHandoffItem[];
    clear: (target?: DesignHandoffTarget) => void;
};

/**
 * In-memory handoff bus. Files remain references to the current tab; durable
 * assets continue to use storageKey and are loaded by the receiving module.
 */
export const useDesignHandoffStore = create<HandoffState>((set, get) => ({
    pending: {},
    send: ((targetOrInput: DesignHandoffTarget | Omit<DesignHandoffBatch, "createdAt">, items?: DesignHandoffItem[], source?: DesignSubModule) => {
        const input = typeof targetOrInput === "string"
            ? { target: targetOrInput, items: items || [], source: source || "art" }
            : targetOrInput;
        if (!input.items.length) return;
        const batch: DesignHandoffBatch = { ...input, items: [...input.items], createdAt: Date.now() };
        set((state) => ({ pending: { ...state.pending, [input.target]: [...(state.pending[input.target] || []), batch] } }));
    }) as HandoffState["send"],
    consume: (target) => {
        const batches = get().pending[target] || [];
        if (!batches.length) return [];
        set((state) => {
            const pending = { ...state.pending };
            delete pending[target];
            return { pending };
        });
        return batches.flatMap((batch) => batch.items);
    },
    clear: (target) => set((state) => target ? ({ pending: { ...state.pending, [target]: [] } }) : ({ pending: {} })),
}));

