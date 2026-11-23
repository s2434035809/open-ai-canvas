import { describe, expect, test } from "bun:test";
import { zlibSync } from "fflate";
import { craftCellCoordinates, craftColumnLabel, displayCraftCell, evaluateCraftFormula } from "../src/pages/design/modules/suite/craft/craft-formulas";
import { CraftHostRegistry, CRAFT_HOSTS, craftRuntime, registerCraftRuntime, resolveCraftHost } from "../src/pages/design/modules/suite/craft/craft-host-registry";
import { decodeCraftJSON, newCraftProject, parseCraftAgentJSON, parseCraftProject, portableCraftJSON, writeCraftFile } from "../src/pages/design/modules/suite/craft/craft-storage";
import { extractCraftPdfText } from "../src/pages/design/modules/suite/craft/craft-pdf-text";

describe("Craft 表格真实公式解析", () => {
    const grid = [
        ["销售额", "成本", "利润"],
        ["100", "30", "=A2-B2"],
        ["200", "80", "=A3-B3"],
        ["", "", ""],
    ];
    test("SUM / AVERAGE / MIN / MAX / COUNT 与范围、嵌套公式", () => {
        expect(evaluateCraftFormula("=SUM(C2:C3)", grid)).toBe(190);
        expect(evaluateCraftFormula("=AVERAGE(A2:A3)", grid)).toBe(150);
        expect(evaluateCraftFormula("=AVG(A2:A3)", grid)).toBe(150);
        expect(evaluateCraftFormula("=MIN(B2:B3)", grid)).toBe(30);
        expect(evaluateCraftFormula("=MAX(B2:B3)", grid)).toBe(80);
        expect(evaluateCraftFormula("=COUNT(A1:A4)", grid)).toBe(2);
        expect(evaluateCraftFormula("=SUM(A2:B3;10)", grid)).toBe(420);
    });
    test("IF 只计算选中的分支，支持字符串、比较与多层嵌套", () => {
        expect(evaluateCraftFormula('=IF(C2>60,"盈利","不足")', grid)).toBe("盈利");
        expect(evaluateCraftFormula("=IF(FALSE,1/0,SUM(A2:A3))", grid)).toBe(300);
        expect(evaluateCraftFormula("=IF(TRUE,10,UNKNOWN())", grid)).toBe(10);
        expect(evaluateCraftFormula('=IF(A2=100,IF(B2<>0,"是","否"),"错误")', grid)).toBe("是");
        expect(evaluateCraftFormula('=IF(1,"a""b")', grid)).toBe('a"b');
    });
    test("算术优先级、指数右结合、负数、拼接", () => {
        expect(evaluateCraftFormula("=2+3*4", grid)).toBe(14);
        expect(evaluateCraftFormula("=(2+3)*4", grid)).toBe(20);
        expect(evaluateCraftFormula("=2^3^2", grid)).toBe(512);
        expect(evaluateCraftFormula("=-2^2", grid)).toBe(-4);
        expect(evaluateCraftFormula('="利润："&C2', grid)).toBe("利润：70");
        expect(evaluateCraftFormula("=.5+1e2", grid)).toBe(100.5);
    });
    test("循环引用、错误输入与越界明确失败，不执行任意代码", () => {
        expect(() => evaluateCraftFormula("=A1", [["=A1"]])).toThrow("#CYCLE!");
        expect(() => evaluateCraftFormula("=B1", [["=B1", "=A1"]])).toThrow("#CYCLE!");
        expect(() => evaluateCraftFormula("=1/0", grid)).toThrow("#DIV/0!");
        expect(() => evaluateCraftFormula("=SUM(A0)", grid)).toThrow("#REF!");
        expect(() => evaluateCraftFormula("=SUM(A1:A1048576)", grid)).toThrow("范围过大");
        expect(() => evaluateCraftFormula("=SUM(1))", grid)).toThrow("#PARSE!");
        expect(() => evaluateCraftFormula('=globalThis["secret"]', grid)).toThrow();
        expect(() => evaluateCraftFormula("=IF(TRUE)", grid)).toThrow("IF");
        expect(displayCraftCell("=A1", [["=A1"]], "A1")).toBe("#CYCLE!");
        expect(evaluateCraftFormula("正文", grid)).toBe("正文");
    });
    test("列名和单元格坐标支持多字母", () => {
        expect(craftColumnLabel(0)).toBe("A");
        expect(craftColumnLabel(25)).toBe("Z");
        expect(craftColumnLabel(26)).toBe("AA");
        expect(craftCellCoordinates("AB12")).toEqual([11, 27]);
        expect(() => craftCellCoordinates("XFE1")).toThrow("#REF!");
    });
});

describe("Craft 注册表与真实工作台路由", () => {
    test("四种本机编辑器及快捷映射齐备", () => {
        expect(CRAFT_HOSTS.filter((entry) => entry.kind === "editor").map((entry) => entry.id)).toEqual(["craft-ppt", "craft-word", "craft-excel", "craft-pdf"]);
        expect(CraftHostRegistry["craft-photoshop"].href).toBe("/plugins/design/art");
        expect(CraftHostRegistry["craft-lightroom"].href).toBe("/plugins/design/suite/color");
        expect(CraftHostRegistry["craft-premiere"].href).toBe("/plugins/design/tv/clip");
        expect(CraftHostRegistry["craft-audition"].href).toBe("/plugins/design/audio/studio");
        expect(resolveCraftHost("__proto__")).toBeUndefined();
        expect(resolveCraftHost("unknown")).toBeUndefined();
    });
    test("扩展插槽验证同源文件桥；未注册状态可判断", () => {
        expect(craftRuntime("craft-cad")).toBeUndefined();
        const remove = registerCraftRuntime("craft-cad", { label: "本机 CAD", path: "/craft/cad", fileBridgeVersion: 1 });
        expect(craftRuntime("craft-cad")?.path).toBe("/craft/cad");
        remove();
        expect(craftRuntime("craft-cad")).toBeUndefined();
        expect(() => registerCraftRuntime("craft-cad", { label: "bad", path: "//evil.example", fileBridgeVersion: 1 })).toThrow("同源");
    });
});

describe("Craft 本机工程和文件夹提交", () => {
    test("工程版本和工具入口严格校验", () => {
        const project = newCraftProject("craft-word");
        expect(parseCraftProject(project)).toEqual(project);
        expect(() => parseCraftProject({ ...project, version: 2 })).toThrow();
        expect(() => parseCraftProject({ ...project, tool: "craft-unknown" })).toThrow();
        expect(() => parseCraftProject({ ...project, updatedAt: "invalid" })).toThrow();
        expect(() => parseCraftProject({ ...project, title: " " })).toThrow();
        expect(parseCraftAgentJSON('```json\n{"ok":true}\n```')).toEqual({ ok: true });
        expect(() => parseCraftAgentJSON("不是JSON")).toThrow();
    });
    test("JSON 工程保留二进制 PDF 附件，重新打开字节完全一致", async () => {
        const project = newCraftProject("craft-pdf");
        project.data = { source: new Blob([new Uint8Array([37, 80, 68, 70, 0, 255])], { type: "application/pdf" }), annotations: [] };
        const reopened = decodeCraftJSON(await portableCraftJSON(project));
        const blob = (reopened.data as { source: Blob }).source;
        expect(blob.type).toBe("application/pdf");
        expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([37, 80, 68, 70, 0, 255]);
        expect(() => decodeCraftJSON(JSON.stringify({ ...project, data: { __craftBlob: true, mime: "a", bytes: [256] } }))).toThrow("附件损坏");
    });
    test("文件桥只在写入成功后 close；失败 abort 并向上报告", async () => {
        const events: string[] = [];
        await writeCraftFile(
            {
                name: "test",
                getFileHandle: async (name) => {
                    events.push(name);
                    return {
                        createWritable: async () => ({
                            write: async () => {
                                events.push("write");
                            },
                            close: async () => {
                                events.push("close");
                            },
                            abort: async () => {
                                events.push("abort");
                            },
                        }),
                    };
                },
            },
            "hello/world.json",
            "{}",
        );
        expect(events).toEqual(["hello-world.json", "write", "close"]);
        await expect(
            writeCraftFile(
                {
                    name: "test",
                    getFileHandle: async () => ({
                        createWritable: async () => ({
                            write: async () => {
                                throw new Error("disk full");
                            },
                            close: async () => {
                                events.push("bad-close");
                            },
                            abort: async () => {
                                events.push("abort");
                            },
                        }),
                    }),
                },
                "file.json",
                "{}",
            ),
        ).rejects.toThrow("disk full");
        expect(events.at(-1)).toBe("abort");
        expect(events).not.toContain("bad-close");
    });
});

describe("PDF 实际文本层提取", () => {
    function pdfStream(content: Uint8Array, flate = false) {
        const header = new TextEncoder().encode(`%PDF-1.4\n1 0 obj\n<< /Length ${content.length}${flate ? " /Filter /FlateDecode" : ""} >>\nstream\n`),
            footer = new TextEncoder().encode("\nendstream\nendobj\n%%EOF");
        const bytes = new Uint8Array(header.length + content.length + footer.length);
        bytes.set(header);
        bytes.set(content, header.length);
        bytes.set(footer, header.length + content.length);
        return bytes.buffer;
    }
    test("真实 PDF 内容流的括号文本、转义、十六进制与压缩", () => {
        expect(extractCraftPdfText(pdfStream(new TextEncoder().encode("BT /F1 12 Tf (Hello\\040World) Tj T* <414243> Tj ET"))).text).toBe("Hello World\nABC");
        expect(extractCraftPdfText(pdfStream(zlibSync(new TextEncoder().encode("BT (Compressed text) Tj ET")), true)).text).toBe("Compressed text");
    });
    test("扫描件只返回空文本，不编造OCR；拒绝非PDF与加密文件", () => {
        expect(extractCraftPdfText(pdfStream(new TextEncoder().encode("q /Im1 Do Q"))).text).toBe("");
        expect(() => extractCraftPdfText(new TextEncoder().encode("not a pdf").buffer)).toThrow("有效");
        expect(() => extractCraftPdfText(new TextEncoder().encode("%PDF-1.4 /Encrypt 1 0 R").buffer)).toThrow("加密");
    });
    test("ToUnicode 字符映射用于中文文字", () => {
        const content = "1 beginbfchar <0001> <4F60> endbfchar\nBT <0001> Tj ET";
        expect(extractCraftPdfText(pdfStream(new TextEncoder().encode(content))).text).toBe("你");
    });
});
