import { DESIGN_MAX_DOC_BYTES, DESIGN_SCHEMA_VERSION } from "@/lib/design/contracts";
import type { DesignDocumentView, SaveDesignDocumentInput } from "@/services/api/design";

export type DesignProjectSubModule = "tv-remix" | "tv-clip" | "tv-filmstage" | "suite-realtime" | "suite-color" | "suite-workflow";

export function createDesignProjectInput<T>(subModule: DesignProjectSubModule, title: string, state: T, storageKeys: readonly string[]): SaveDesignDocumentInput {
    const name = title.trim();
    if (!name || [...name].length > 120) throw new Error("工程名称须为 1–120 字。");
    const keys = [...new Set(storageKeys)];
    if (keys.some((key) => !/^resource:[^\s/]+$/.test(key))) throw new Error("请先将工程素材保存到影策资产库。");
    const body = JSON.stringify(state, (_key, value: unknown) => {
        if (typeof value === "string" && /^(?:data:(?:image|video|audio|application\/octet-stream)\/?.*;base64,|blob:)/i.test(value)) {
            throw new Error("工程正文只能保存素材引用和参数。");
        }
        return value;
    });
    if (!body || new Blob([body]).size > DESIGN_MAX_DOC_BYTES - 4096) throw new Error("工程参数过大，请精简后保存。");
    return {
        title: name,
        description: "",
        coverUrl: "",
        pageCount: 0,
        doc: { schemaVersion: DESIGN_SCHEMA_VERSION, title: name, preset: "", pages: [], metadata: { subModule, projectVersion: 1, storageKeys: keys, project: state } },
    };
}

export function readDesignProject<T>(document: DesignDocumentView, subModule: DesignProjectSubModule, parseState: (value: unknown) => T) {
    const metadata = document.doc.metadata;
    if (metadata?.subModule !== subModule || metadata.projectVersion !== 1) throw new Error("此工程不属于当前工具，或使用了无法读取的版本。");
    return parseState(metadata.project);
}
