import { useEffect, useState } from "react";
import { Button, Select } from "antd";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Node, mergeAttributes } from "@tiptap/core";
import mammoth from "mammoth";
import { saveAs } from "file-saver";
import { CraftAiAssistant } from "./CraftAiAssistant";
import { craftError, escapeCraftHTML } from "./craft-storage";
import type { CraftEditorProps } from "./craft-types";

const LocalImage = Node.create({
    name: "image",
    group: "block",
    atom: true,
    addAttributes() {
        return {
            src: { default: "", parseHTML: (element) => element.getAttribute("src") },
            alt: { default: "", parseHTML: (element) => element.getAttribute("alt") || "" },
        };
    },
    parseHTML() {
        return [{ tag: "img[src]", getAttrs: (element) => (/^(data:image\/(png|jpeg|webp|gif);base64,)/i.test((element as HTMLElement).getAttribute("src") || "") ? {} : false) }];
    },
    renderHTML({ HTMLAttributes }) {
        return ["img", mergeAttributes(HTMLAttributes, { style: "max-width:100%;height:auto" })];
    },
});
export type CraftWordData = { html: string };
export function parseCraftWordData(value: unknown): CraftWordData {
    if (!value || typeof value !== "object" || !("html" in value) || typeof value.html !== "string") throw new Error("Word 工程缺少文档内容。");
    return { html: value.html };
}
function wordMarkdown(root: HTMLElement): string {
    function node(value: globalThis.Node): string {
        if (value.nodeType === 3) return value.textContent || "";
        if (!(value instanceof HTMLElement)) return "";
        const content = Array.from(value.childNodes).map(node).join("");
        switch (value.tagName) {
            case "H1":
            case "H2":
            case "H3":
            case "H4":
            case "H5":
            case "H6":
                return `${"#".repeat(Number(value.tagName[1]))} ${content}\n\n`;
            case "P":
                return `${content}\n\n`;
            case "BR":
                return "\n";
            case "STRONG":
                return `**${content}**`;
            case "EM":
                return `*${content}*`;
            case "S":
                return `~~${content}~~`;
            case "LI":
                return `- ${content.trim()}\n`;
            case "UL":
            case "OL":
                return `${content}\n`;
            case "BLOCKQUOTE":
                return `${content
                    .trim()
                    .split("\n")
                    .map((line) => `> ${line}`)
                    .join("\n")}\n\n`;
            case "CODE":
                return `\`${content}\``;
            case "PRE":
                return `\n\`\`\`\n${value.textContent || ""}\n\`\`\`\n`;
            case "HR":
                return "\n---\n";
            case "A":
                return `[${content}](${value.getAttribute("href") || ""})`;
            case "IMG":
                return `![${value.getAttribute("alt") || ""}](${value.getAttribute("src") || ""})`;
            default:
                return content;
        }
    }
    return Array.from(root.childNodes).map(node).join("").trim();
}
export function CraftWord({ data, onChange, file, registerExporter, onError }: CraftEditorProps) {
    const [mode, setMode] = useState("append");
    const [revision, setRevision] = useState(0);
    const editor = useEditor({
        immediatelyRender: false,
        extensions: [StarterKit, LocalImage],
        content: data ? parseCraftWordData(data).html : "<p></p>",
        onUpdate({ editor }) {
            onChange({ html: editor.getHTML() });
            setRevision((value) => value + 1);
        },
        editorProps: { attributes: { class: "craft-word-content", "aria-label": "文档编辑区域" } },
    });
    useEffect(() => {
        if (!file || !editor) return;
        let current = true;
        void (async () => {
            try {
                const name = file.file.name.toLowerCase();
                let html: string;
                if (name.endsWith(".docx")) {
                    const result = await mammoth.convertToHtml({ arrayBuffer: await file.file.arrayBuffer() });
                    html = result.value;
                    if (result.messages.length && current) onError(result.messages.map((item) => item.message).join("；"));
                } else if (/\.(html|htm)$/.test(name)) html = await file.file.text();
                else if (/\.(txt|md)$/.test(name))
                    html = (await file.file.text())
                        .split(/\n\s*\n/)
                        .map((text) => `<p>${escapeCraftHTML(text).replace(/\n/g, "<br>")}</p>`)
                        .join("");
                else throw new Error("请选择 DOCX、HTML、TXT 或 Markdown 文档。");
                if (current) editor.commands.setContent(html, { emitUpdate: true });
            } catch (error) {
                if (current) onError(craftError(error));
            }
        })();
        return () => {
            current = false;
        };
    }, [file, editor]);
    useEffect(() => {
        if (!editor) return;
        const html = () =>
            `<!doctype html><html lang="zh"><meta charset="utf-8"><title>影策文档</title><style>body{font:16px/1.7 system-ui;max-width:800px;margin:48px auto;color:#172432}img{max-width:100%}blockquote{border-left:3px solid #ccc;padding-left:20px}@media print{body{margin:0}}</style><body>${editor.getHTML()}</body></html>`;
        registerExporter([
            { label: "HTML 文档", run: () => saveAs(new Blob([html()], { type: "text/html" }), "文档.html") },
            {
                label: "Markdown",
                run: () => {
                    const dom = new DOMParser().parseFromString(editor.getHTML(), "text/html");
                    saveAs(new Blob([wordMarkdown(dom.body)], { type: "text/markdown;charset=utf-8" }), "文档.md");
                },
            },
            {
                label: "打印 / 保存 PDF",
                run: () => {
                    const frame = document.createElement("iframe");
                    frame.title = "文档打印";
                    frame.style.position = "fixed";
                    frame.style.width = "1px";
                    frame.style.height = "1px";
                    frame.style.opacity = "0";
                    frame.srcdoc = html();
                    frame.onload = () => {
                        const view = frame.contentWindow;
                        if (!view) {
                            onError("打印窗口不可用。");
                            frame.remove();
                            return;
                        }
                        view.addEventListener("afterprint", () => frame.remove(), { once: true });
                        view.focus();
                        view.print();
                    };
                    document.body.appendChild(frame);
                },
            },
        ]);
    }, [editor, registerExporter]);
    return (
        <div className="craft-editor craft-word">
            <main>
                <div className="craft-toolbar">
                    <Select
                        aria-label="段落样式"
                        value={editor?.isActive("heading", { level: 1 }) ? "h1" : editor?.isActive("heading", { level: 2 }) ? "h2" : "p"}
                        options={[
                            { value: "p", label: "正文" },
                            { value: "h1", label: "标题 1" },
                            { value: "h2", label: "标题 2" },
                        ]}
                        onChange={(value) =>
                            value === "p"
                                ? editor?.chain().focus().setParagraph().run()
                                : editor
                                      ?.chain()
                                      .focus()
                                      .toggleHeading({ level: value === "h1" ? 1 : 2 })
                                      .run()
                        }
                        classNames={{ popup: { root: "mona-dark-select-popup" } }}
                    />
                    <Button aria-pressed={editor?.isActive("bold")} onClick={() => editor?.chain().focus().toggleBold().run()}>
                        <b>粗体</b>
                    </Button>
                    <Button aria-pressed={editor?.isActive("italic")} onClick={() => editor?.chain().focus().toggleItalic().run()}>
                        斜体
                    </Button>
                    <Button onClick={() => editor?.chain().focus().toggleBulletList().run()}>无序列表</Button>
                    <Button onClick={() => editor?.chain().focus().toggleOrderedList().run()}>有序列表</Button>
                    <Button onClick={() => editor?.chain().focus().toggleBlockquote().run()}>引用</Button>
                    <Button onClick={() => editor?.chain().focus().undo().run()} disabled={!editor?.can().undo()}>
                        撤销
                    </Button>
                    <Button onClick={() => editor?.chain().focus().redo().run()} disabled={!editor?.can().redo()}>
                        重做
                    </Button>
                </div>
                <div className="craft-word-paper-scroll">
                    <EditorContent editor={editor} />
                </div>
                <p className="craft-footnote craft-word-status">
                    <span>{editor?.getText().length || 0} 字</span>
                    <span>DOCX 文字与内嵌图片可编辑，复杂分页以导入结果为准。</span>
                </p>
            </main>
            <div>
                <Select
                    aria-label="AI 应用方式"
                    value={mode}
                    onChange={setMode}
                    options={[
                        { value: "append", label: "追加到文末" },
                        { value: "selection", label: "替换选中文本" },
                        { value: "replace", label: "替换整篇文档" },
                    ]}
                    classNames={{ popup: { root: "mona-dark-select-popup" } }}
                />
                <CraftAiAssistant
                    title="小影 · 写作与改写"
                    instruction="请根据要求写作或改写当前文档。返回纯文本正文，可使用换行；不要 HTML，不要解释操作。"
                    context={revision >= 0 ? editor?.getText() || "" : ""}
                    onApply={(text) => {
                        if (!editor) throw new Error("编辑器仍在初始化。");
                        const html = text
                            .split(/\n\s*\n/)
                            .map((paragraph) => `<p>${escapeCraftHTML(paragraph).replace(/\n/g, "<br>")}</p>`)
                            .join("");
                        if (mode === "replace") editor.commands.setContent(html, { emitUpdate: true });
                        else if (mode === "selection") {
                            if (editor.state.selection.empty) throw new Error("请先在文档中选中需要替换的文字。");
                            editor.chain().focus().insertContent(html).run();
                        } else editor.chain().focus("end").insertContent(html).run();
                    }}
                />
            </div>
        </div>
    );
}
