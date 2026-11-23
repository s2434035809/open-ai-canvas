import { useMemo, useState } from "react";
import { InputNumber, Select, Slider } from "antd";
import { Calculator } from "lucide-react";
import { calculateEcommerceRoi, type EcommerceRoiInput } from "./ecommerce-model";
import type { EcommerceLocalOptions } from "./ecommerce-media";

export function EcommerceRoiCalculator() {
    const [values, setValues] = useState<EcommerceRoiInput>({ price: 199, unitCost: 65, platformFeePercent: 5, adSpend: 2000, orders: 50, refundPercent: 3, otherCost: 300 });
    const result = useMemo(() => calculateEcommerceRoi(values), [values]);
    const currency = (value: number) => new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", maximumFractionDigits: 2 }).format(value);
    const fields: Array<[keyof EcommerceRoiInput, string, string]> = [
        ["price", "商品售价", "元 / 单"],
        ["unitCost", "每单成本（含物流）", "元 / 单"],
        ["orders", "订单数", "单"],
        ["adSpend", "广告支出", "元"],
        ["platformFeePercent", "平台费率", "%"],
        ["refundPercent", "退货率", "%"],
        ["otherCost", "其他固定支出", "元"],
    ];
    return (
        <section className="decom-roi" aria-label="ROI 计算器">
            <div className="decom-roi-title">
                <Calculator size={24} aria-hidden />
                <div>
                    <h2>先算清楚，再投放</h2>
                    <p>实时计算利润、投入回报与盈亏平衡点。</p>
                </div>
            </div>
            <div className="decom-roi-layout">
                <div className="decom-roi-inputs">
                    {fields.map(([key, label, suffix]) => (
                        <label key={key}>
                            <span>{label}</span>
                            <InputNumber
                                aria-label={label}
                                min={0}
                                max={key.endsWith("Percent") ? 100 : undefined}
                                precision={key === "orders" ? 0 : 2}
                                addonAfter={suffix}
                                value={values[key]}
                                onChange={(value) => {
                                    const nonNegative = Math.max(0, value ?? 0);
                                    const normalized = key.endsWith("Percent") ? Math.min(100, nonNegative) : key === "orders" ? Math.round(nonNegative) : nonNegative;
                                    setValues((current) => ({ ...current, [key]: normalized }));
                                }}
                            />
                        </label>
                    ))}
                </div>
                <div className="decom-roi-results" aria-live="polite">
                    <dl>
                        <div>
                            <dt>预计净利润</dt>
                            <dd>{currency(result.profit)}</dd>
                        </div>
                        <div>
                            <dt>投入回报率 ROI</dt>
                            <dd>{result.roi == null ? "暂无成本" : `${(result.roi * 100).toFixed(2)}%`}</dd>
                        </div>
                        <div>
                            <dt>广告回报倍数 ROAS</dt>
                            <dd>{result.roas == null ? "未投广告" : `${result.roas.toFixed(2)} 倍`}</dd>
                        </div>
                        <div>
                            <dt>净销售额</dt>
                            <dd>{currency(result.revenue)}</dd>
                        </div>
                        <div>
                            <dt>总成本</dt>
                            <dd>{currency(result.totalCost)}</dd>
                        </div>
                        <div>
                            <dt>盈亏平衡订单数</dt>
                            <dd>{result.breakEvenOrders == null ? "单笔贡献利润不足" : `${result.breakEvenOrders} 单`}</dd>
                        </div>
                        <div>
                            <dt>盈亏平衡 ROAS</dt>
                            <dd>{result.breakEvenRoas == null ? "无法回本" : result.breakEvenRoas.toFixed(2)}</dd>
                        </div>
                    </dl>
                    <p className="decom-muted">净销售额 = 售价 × 订单 ×（1 − 退货率）。ROI = 净利润 ÷ 全部成本。商品成本按全部订单计入，平台费按净销售额计入。</p>
                </div>
            </div>
        </section>
    );
}

export function EcommerceLocalControls({ toolName, value, onChange }: { toolName: string; value: EcommerceLocalOptions; onChange: (value: EcommerceLocalOptions) => void }) {
    const patch = (update: Partial<EcommerceLocalOptions>) => onChange({ ...value, ...update });
    return (
        <div className="decom-local-controls">
            {!["图片压缩", "格式转换", "图片切图"].includes(toolName) && (
                <div className="decom-form-row">
                    <label>
                        <span>输出宽度</span>
                        <InputNumber aria-label="输出宽度" min={1} max={16384} precision={0} value={value.width} onChange={(width) => patch({ width: width || 1 })} />
                    </label>
                    <label>
                        <span>输出高度</span>
                        <InputNumber aria-label="输出高度" min={1} max={16384} precision={0} value={value.height} onChange={(height) => patch({ height: height || 1 })} />
                    </label>
                </div>
            )}
            {toolName === "图片切图" && (
                <div className="decom-form-row">
                    <label>
                        <span>行数</span>
                        <InputNumber aria-label="切图行数" min={1} max={20} precision={0} value={value.rows} onChange={(rows) => patch({ rows: rows || 1 })} />
                    </label>
                    <label>
                        <span>列数</span>
                        <InputNumber aria-label="切图列数" min={1} max={20} precision={0} value={value.columns} onChange={(columns) => patch({ columns: columns || 1 })} />
                    </label>
                </div>
            )}
            {toolName === "多图拼接" && (
                <label>
                    <span>拼接方向</span>
                    <Select
                        aria-label="拼接方向"
                        value={value.direction}
                        onChange={(direction) => patch({ direction })}
                        options={[
                            { value: "vertical", label: "纵向长图" },
                            { value: "horizontal", label: "横向拼接" },
                        ]}
                        classNames={{ popup: { root: "mona-dark-select-popup" } }}
                    />
                </label>
            )}
            {!["图片压缩", "格式转换", "图片切图", "多图拼接"].includes(toolName) && (
                <label>
                    <span>内容适配</span>
                    <Select
                        aria-label="内容适配"
                        value={value.fit}
                        onChange={(fit) => patch({ fit })}
                        options={[
                            { value: "contain", label: "完整保留 · 留白" },
                            { value: "cover", label: "填满画面 · 居中裁剪" },
                        ]}
                        classNames={{ popup: { root: "mona-dark-select-popup" } }}
                    />
                </label>
            )}
            <label>
                <span>文件格式</span>
                <Select
                    aria-label="输出文件格式"
                    value={value.format}
                    onChange={(format) => patch({ format })}
                    options={[
                        { value: "png", label: "PNG · 无损" },
                        { value: "jpeg", label: "JPEG" },
                        { value: "webp", label: "WebP" },
                    ]}
                    classNames={{ popup: { root: "mona-dark-select-popup" } }}
                />
            </label>
            {value.format !== "png" && (
                <label>
                    <span>压缩质量 {Math.round(value.quality * 100)}%</span>
                    <Slider aria-label="压缩质量" min={10} max={100} value={Math.round(value.quality * 100)} onChange={(quality) => patch({ quality: quality / 100 })} />
                </label>
            )}
            <p className="decom-muted">直接处理本地像素。PNG 是无损编码；JPEG、WebP 可调压缩质量。批量改尺寸与格式转换支持一次上传多张。</p>
        </div>
    );
}
