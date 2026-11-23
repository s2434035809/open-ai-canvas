import { useEffect, useMemo, useState } from "react";
import { Button, Input, Select, Space } from "antd";
import Papa from "papaparse";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { saveAs } from "file-saver";
import { CraftAiAssistant } from "./CraftAiAssistant";
import { craftError, parseCraftAgentJSON } from "./craft-storage";
import { craftColumnLabel, displayCraftCell } from "./craft-formulas";
import type { CraftEditorProps } from "./craft-types";

export type CraftExcelData = { grid: string[][]; chart: "bar" | "line"; labelColumn: number; valueColumn: number };
export function parseCraftExcelData(value: unknown): CraftExcelData {
    if (
        !value ||
        typeof value !== "object" ||
        !("grid" in value) ||
        !Array.isArray(value.grid) ||
        !value.grid.length ||
        value.grid.length > 1000 ||
        value.grid.some((row: unknown) => !Array.isArray(row) || !row.length || row.length > 100 || row.some((cell) => typeof cell !== "string"))
    )
        throw new Error("表格需要 1–1000 行、1–100 列字符串单元格。");
    const input = value as CraftExcelData;
    if (
        !["bar", "line"].includes(input.chart) ||
        !Number.isInteger(input.labelColumn) ||
        !Number.isInteger(input.valueColumn) ||
        input.labelColumn < 0 ||
        input.valueColumn < 0 ||
        input.labelColumn >= Math.max(...input.grid.map((row) => row.length)) ||
        input.valueColumn >= Math.max(...input.grid.map((row) => row.length))
    )
        throw new Error("表格图表列配置无效。");
    const columns = Math.max(...input.grid.map((row) => row.length));
    return { ...input, grid: input.grid.map((row) => [...row, ...Array<string>(columns - row.length).fill("")]) };
}
export function CraftExcel({ data, onChange, file, registerExporter, onError }: CraftEditorProps) {
    const [document, setDocument] = useState<CraftExcelData>(() => (data ? parseCraftExcelData(data) : { grid: Array.from({ length: 20 }, () => Array<string>(8).fill("")), chart: "bar", labelColumn: 0, valueColumn: 1 }));
    const [active, setActive] = useState<[number, number]>([0, 0]);
    const [editing, setEditing] = useState("");
    const change = (next: CraftExcelData) => {
        setDocument(next);
        onChange(next);
    };
    const columns = document.grid[0].length;
    const computed = useMemo(() => document.grid.map((row, index) => row.map((cell, col) => displayCraftCell(cell, document.grid, `${craftColumnLabel(col)}${index + 1}`))), [document.grid]);
    const chartData = useMemo(
        () =>
            computed
                .slice(1)
                .filter((row) => row[document.labelColumn] !== "" || row[document.valueColumn] !== "")
                .map((row) => ({ name: String(row[document.labelColumn]), value: Number(row[document.valueColumn]) }))
                .filter((row) => Number.isFinite(row.value)),
        [computed, document.labelColumn, document.valueColumn],
    );
    const setCell = (row: number, col: number, value: string) => change({ ...document, grid: document.grid.map((cells, index) => (index === row ? cells.map((cell, index) => (index === col ? value : cell)) : cells)) });
    useEffect(() => {
        if (!file) return;
        let current = true;
        void (async () => {
            try {
                if (!/\.(csv|tsv|txt)$/i.test(file.file.name)) throw new Error("请选择 CSV 或 TSV 表格。");
                const parsed = Papa.parse<string[]>(await file.file.text(), { skipEmptyLines: "greedy", delimiter: file.file.name.endsWith(".tsv") ? "\t" : undefined });
                const errors = parsed.errors.filter((error) => error.code !== "UndetectableDelimiter");
                if (errors.length) throw new Error(errors.map((error) => `第 ${(error.row || 0) + 1} 行：${error.message}`).join("；"));
                const result = parseCraftExcelData({ grid: parsed.data, chart: "bar", labelColumn: 0, valueColumn: parsed.data[0]?.length > 1 ? 1 : 0 });
                if (current) {
                    change(result);
                    setActive([0, 0]);
                }
            } catch (error) {
                if (current) onError(craftError(error));
            }
        })();
        return () => {
            current = false;
        };
    }, [file]);
    useEffect(() => {
        registerExporter([
            { label: "CSV（公式计算值）", run: () => saveAs(new Blob(["\ufeff", Papa.unparse(computed)], { type: "text/csv;charset=utf-8" }), "表格.csv") },
            { label: "CSV（保留公式）", run: () => saveAs(new Blob(["\ufeff", Papa.unparse(document.grid)], { type: "text/csv;charset=utf-8" }), "表格公式.csv") },
        ]);
    }, [document.grid, computed, registerExporter]);
    const chartChildren = (
        <>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--user-border)" />
            <XAxis dataKey="name" stroke="var(--user-ink-muted)" />
            <YAxis stroke="var(--user-ink-muted)" />
            <Tooltip contentStyle={{ background: "var(--user-surface)", borderColor: "var(--user-border)", color: "var(--user-ink)" }} />
            {document.chart === "bar" ? (
                <Bar dataKey="value" name={String(computed[0]?.[document.valueColumn] || "数值")} fill="var(--user-accent)" />
            ) : (
                <Line type="monotone" dataKey="value" name={String(computed[0]?.[document.valueColumn] || "数值")} stroke="var(--user-accent)" strokeWidth={2} dot={false} />
            )}
        </>
    );
    return (
        <div className="craft-editor craft-excel">
            <main>
                <div className="craft-toolbar">
                    <Button disabled={document.grid.length >= 1000} onClick={() => change({ ...document, grid: [...document.grid, Array<string>(columns).fill("")] })}>
                        添加行
                    </Button>
                    <Button disabled={columns >= 100} onClick={() => change({ ...document, grid: document.grid.map((row) => [...row, ""]) })}>
                        添加列
                    </Button>
                    <Button
                        disabled={document.grid.length <= 1}
                        onClick={() => {
                            change({ ...document, grid: document.grid.filter((_, row) => row !== active[0]) });
                            setActive([0, active[1]]);
                        }}
                    >
                        删除当前行
                    </Button>
                    <Button
                        disabled={columns <= 1}
                        onClick={() => {
                            change({ ...document, grid: document.grid.map((row) => row.filter((_, col) => col !== active[1])), labelColumn: Math.min(document.labelColumn, columns - 2), valueColumn: Math.min(document.valueColumn, columns - 2) });
                            setActive([active[0], 0]);
                        }}
                    >
                        删除当前列
                    </Button>
                </div>
                <label className="craft-formula-bar">
                    <strong>
                        {craftColumnLabel(active[1])}
                        {active[0] + 1}
                    </strong>
                    <span>fx</span>
                    <Input aria-label="公式或单元格值" value={document.grid[active[0]]?.[active[1]] || ""} onChange={(event) => setCell(active[0], active[1], event.target.value)} />
                </label>
                <div className="craft-sheet-wrap">
                    <table className="craft-sheet">
                        <thead>
                            <tr>
                                <th aria-label="行号" />
                                {Array.from({ length: columns }, (_, col) => (
                                    <th key={col}>{craftColumnLabel(col)}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {document.grid.map((row, rowIndex) => (
                                <tr key={rowIndex}>
                                    <th>{rowIndex + 1}</th>
                                    {row.map((value, col) => {
                                        const ref = `${craftColumnLabel(col)}${rowIndex + 1}`;
                                        return (
                                            <td key={col} className={active[0] === rowIndex && active[1] === col ? "is-active" : ""}>
                                                <input
                                                    aria-label={ref}
                                                    value={editing === ref ? value : String(computed[rowIndex][col])}
                                                    onFocus={() => {
                                                        setActive([rowIndex, col]);
                                                        setEditing(ref);
                                                    }}
                                                    onBlur={() => setEditing("")}
                                                    onChange={(event) => setCell(rowIndex, col, event.target.value)}
                                                    title={String(computed[rowIndex][col])}
                                                />
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p className="craft-footnote">支持 SUM / AVERAGE / MIN / MAX / COUNT / IF、A1:B5 范围、比较与算术；循环引用和公式错误直接显示。</p>
                <section className="craft-chart">
                    <Space wrap>
                        <Select
                            aria-label="图表类型"
                            value={document.chart}
                            onChange={(chart) => change({ ...document, chart })}
                            options={[
                                { value: "bar", label: "柱状图" },
                                { value: "line", label: "折线图" },
                            ]}
                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                        />
                        <Select
                            aria-label="分类列"
                            value={document.labelColumn}
                            onChange={(labelColumn) => change({ ...document, labelColumn })}
                            options={Array.from({ length: columns }, (_, col) => ({ value: col, label: `${craftColumnLabel(col)} · 分类` }))}
                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                        />
                        <Select
                            aria-label="数值列"
                            value={document.valueColumn}
                            onChange={(valueColumn) => change({ ...document, valueColumn })}
                            options={Array.from({ length: columns }, (_, col) => ({ value: col, label: `${craftColumnLabel(col)} · 数值` }))}
                            classNames={{ popup: { root: "mona-dark-select-popup" } }}
                        />
                    </Space>
                    <div className="craft-chart-stage">
                        <ResponsiveContainer width="100%" height="100%">
                            {document.chart === "bar" ? <BarChart data={chartData}>{chartChildren}</BarChart> : <LineChart data={chartData}>{chartChildren}</LineChart>}
                        </ResponsiveContainer>
                    </div>
                    <p>首行为表头，后续行随单元格修改实时绘图。</p>
                </section>
            </main>
            <CraftAiAssistant
                title="小影 · 表格数据"
                instruction={'根据用户要求生成或整理表格。只返回 JSON：{"grid":[["列名","数值"],["数据","10"]]}。每格为字符串，首行为标题；可使用受支持的公式。不超过1000行100列，不要Markdown围栏。'}
                context={JSON.stringify(document.grid)}
                onApply={(text) => {
                    const parsed = parseCraftAgentJSON(text) as { grid?: unknown };
                    const next = parseCraftExcelData({ grid: parsed.grid, chart: document.chart, labelColumn: 0, valueColumn: Array.isArray(parsed.grid) && Array.isArray(parsed.grid[0]) && parsed.grid[0].length > 1 ? 1 : 0 });
                    change(next);
                    setActive([0, 0]);
                }}
            />
        </div>
    );
}
