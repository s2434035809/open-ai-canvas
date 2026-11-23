export type CraftExporter = { label: string; run: () => void | Promise<void> };

export type CraftEditorProps = {
    data: unknown;
    onChange: (data: unknown) => void;
    file: { file: File; request: number } | null;
    registerExporter: (items: CraftExporter[]) => void;
    active: boolean;
    onError: (message: string) => void;
};
