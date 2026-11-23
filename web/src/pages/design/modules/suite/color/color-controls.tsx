import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { Button, Select } from "antd";
import { ArrowDownUp, ChevronDown, Contrast, Droplets, FlipHorizontal2, FlipVertical2, Moon, Pipette, RotateCcw, RotateCw, Sun, SunMedium, Thermometer, Upload } from "lucide-react";
import { BASIC_CONTROLS, CROP_RATIOS, CURVE_CHANNELS, DEFAULT_COLOR_GRADING, HUE_CHANNELS, LUT_PRESETS, WHEELS, cropGeometry, sampleCurve, type ColorCrop, type ColorGradingParams, type CurvePoint, type RGB } from "./color-grading";
import { mediaSize, type ColorSource } from "./color-renderer";

export type ColorGesture = { begin: () => void; end: () => void };
type RangeProps = {
    label: string;
    icon?: ReactNode;
    value: number;
    min: number;
    max: number;
    step?: number;
    unit?: string;
    trackKind?: "default" | "temp" | "tint" | "saturation";
    onChange: (value: number) => void;
    gesture?: ColorGesture;
    disabled?: boolean;
};

export function ColorRange({ label, icon, value, min, max, step = 1, unit = "", trackKind = "default", onChange, gesture, disabled }: RangeProps) {
    const rounded = Math.round(value * 100) / 100;
    return (
        <label className={`design-color-range is-track-${trackKind}`}>
            <span className="design-color-range-label">
                {icon}
                {label}
            </span>
            <span className="design-color-range-num">
                <input
                    className="design-color-num-input"
                    aria-label={`${label}数值`}
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    value={rounded}
                    disabled={disabled}
                    onChange={(event) => {
                        const next = Number(event.currentTarget.value);
                        if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
                    }}
                />
                {unit ? <small>{unit.trim()}</small> : null}
            </span>
            <input
                className="design-color-slider"
                aria-label={label}
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                disabled={disabled}
                onPointerDown={gesture?.begin}
                onPointerUp={gesture?.end}
                onPointerCancel={gesture?.end}
                onLostPointerCapture={gesture?.end}
                onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
            />
        </label>
    );
}

const basicIcons = {
    exposure: Sun,
    contrast: Contrast,
    highlights: SunMedium,
    shadows: Moon,
    temperature: Thermometer,
    tint: Pipette,
    saturation: Droplets,
} as const;

function ColorSection({ title, children, expanded }: { title: string; children: ReactNode; expanded?: boolean }) {
    return (
        <details className="design-color-section" open={expanded}>
            <summary>
                <span>{title}</span>
                <ChevronDown size={14} aria-hidden="true" />
            </summary>
            <div className="design-color-fields">{children}</div>
        </details>
    );
}

const limit = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const count = (value: number) => Math.round(value * 1000) / 1000;

function colorWheelPoint([r, g, b]: RGB) {
    return [limit((r - b) / 200 + 0.5), limit((2 * g - r - b) / 400 + 0.5)] as const;
}

function ColorWheel({ value, onChange, gesture }: { value: RGB; onChange: (value: RGB) => void; gesture: ColorGesture }) {
    const [x, y] = colorWheelPoint(value);
    const draw = (event: PointerEvent<HTMLDivElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const px = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const py = ((event.clientY - rect.top) / rect.height) * 2 - 1;
        const radius = Math.max(1, Math.hypot(px, py));
        const red = px / radius;
        const green = py / radius;
        onChange([red - green / 2, green, -red - green / 2].map((channel) => Math.round(limit(channel * 100, -100, 100))) as RGB);
    };
    return (
        <div
            className="design-color-wheel"
            aria-hidden="true"
            onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                gesture.begin();
                draw(event);
            }}
            onPointerMove={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) draw(event);
            }}
            onLostPointerCapture={gesture.end}
            onPointerCancel={gesture.end}
        >
            <i style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />
        </div>
    );
}

const MIN_CURVE_SPACING = 0.005;
const CURVE_PADDING = 9;

function CurveEditor({ points, change, gesture, color }: { points: CurvePoint[]; change: (points: CurvePoint[]) => void; gesture: ColorGesture; color: string }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const dragIndex = useRef<number | undefined>(undefined);
    const [selected, setSelected] = useState(0);
    const selectedIndex = Math.min(selected, points.length - 1);
    const draw = () => {
        if (!canvas.current) return;
        const ctx = canvas.current.getContext("2d");
        if (!ctx) return;
        const { width, height } = canvas.current;
        const w = width - 2 * CURVE_PADDING;
        const h = height - 2 * CURVE_PADDING;
        const css = getComputedStyle(canvas.current);
        ctx.clearRect(0, 0, width, height);
        ctx.strokeStyle = css.borderColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i <= 4; i++) {
            const x = CURVE_PADDING + (w * i) / 4;
            const y = CURVE_PADDING + (h * i) / 4;
            ctx.moveTo(x, CURVE_PADDING);
            ctx.lineTo(x, height - CURVE_PADDING);
            ctx.moveTo(CURVE_PADDING, y);
            ctx.lineTo(width - CURVE_PADDING, y);
        }
        ctx.stroke();
        ctx.strokeStyle = css.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i <= 128; i++) {
            const x = i / 128;
            const y = sampleCurve(points, x);
            ctx.lineTo(CURVE_PADDING + x * w, CURVE_PADDING + (1 - y) * h);
        }
        ctx.stroke();
        points.forEach(([x, y], index) => {
            ctx.beginPath();
            ctx.arc(CURVE_PADDING + x * w, CURVE_PADDING + (1 - y) * h, index === selectedIndex ? 5 : 3.5, 0, 2 * Math.PI);
            ctx.fillStyle = css.color;
            ctx.fill();
        });
    };
    useEffect(draw, [points, selectedIndex, color]);

    const coordinate = (event: PointerEvent<HTMLCanvasElement>): CurvePoint => {
        const { currentTarget: target, clientX, clientY } = event;
        const rect = target.getBoundingClientRect();
        const x = ((clientX - rect.left) / rect.width) * target.width;
        const y = ((clientY - rect.top) / rect.height) * target.height;
        return [count(limit((x - CURVE_PADDING) / (target.width - CURVE_PADDING * 2))), count(limit(1 - (y - CURVE_PADDING) / (target.height - CURVE_PADDING * 2)))];
    };
    const updatePoint = (index: number, x: number, y: number) => {
        const next = [...points];
        const fixed = index === 0 || index === points.length - 1;
        const xNormalized = fixed ? points[index]![0] : count(limit(x, points[index - 1]![0] + MIN_CURVE_SPACING, points[index + 1]![0] - MIN_CURVE_SPACING));
        next[index] = [xNormalized, y];
        change(next);
    };
    const add = (x: number, y: number) => {
        const index = points.findIndex(([pointX]) => pointX > x);
        if (index <= 0 || points.length >= 16 || x - points[index - 1]![0] < MIN_CURVE_SPACING || points[index]![0] - x < MIN_CURVE_SPACING) return;
        change([...points.slice(0, index), [x, y], ...points.slice(index)]);
        setSelected(index);
        return index;
    };
    const pointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
        if (event.button !== 0) return;
        gesture.begin();
        const [x, y] = coordinate(event);
        let index: number | undefined = points.findIndex(([pointX, pointY]) => Math.hypot(pointX - x, pointY - y) < 0.055);
        if (index === -1) index = add(x, y);
        if (index === undefined) {
            gesture.end();
            return;
        }
        dragIndex.current = index;
        setSelected(index);
        event.currentTarget.setPointerCapture(event.pointerId);
    };
    const finish = () => {
        dragIndex.current = undefined;
        gesture.end();
    };
    const [x, y] = points[selectedIndex]!;
    return (
        <>
            <canvas
                className="design-color-curve"
                aria-hidden="true"
                width={300}
                height={168}
                style={{ color }}
                ref={canvas}
                onPointerDown={pointerDown}
                onPointerMove={(event) => {
                    if (dragIndex.current !== undefined) updatePoint(dragIndex.current, ...coordinate(event));
                }}
                onPointerCancel={finish}
                onLostPointerCapture={finish}
            />
            <div className="design-color-inline">
                <Select
                    aria-label="当前曲线控制点"
                    size="small"
                    value={selectedIndex}
                    onChange={setSelected}
                    options={points.map(([pointX], index) => ({ value: index, label: `点 ${Math.round(pointX * 100)}%` }))}
                    classNames={{ popup: { root: "mona-dark-select-popup" } }}
                />
                <Button
                    size="small"
                    disabled={points.length >= 16}
                    onClick={() => {
                        let largest = 1;
                        for (let i = 2; i < points.length; i++) if (points[i]![0] - points[i - 1]![0] > points[largest]![0] - points[largest - 1]![0]) largest = i;
                        const xNext = count((points[largest]![0] + points[largest - 1]![0]) / 2);
                        add(xNext, count(sampleCurve(points, xNext)));
                    }}
                >
                    添加点
                </Button>
                <Button size="small" disabled={selectedIndex === 0 || selectedIndex === points.length - 1} onClick={() => change(points.filter((_, index) => index !== selectedIndex))}>
                    移除点
                </Button>
            </div>
            <ColorRange label="输入" min={0} max={100} value={x * 100} step={0.1} unit="%" disabled={selectedIndex === 0 || selectedIndex === points.length - 1} gesture={gesture} onChange={(value) => updatePoint(selectedIndex, value / 100, y)} />
            <ColorRange label="输出" min={0} max={100} value={y * 100} step={0.1} unit="%" gesture={gesture} onChange={(value) => updatePoint(selectedIndex, x, value / 100)} />
        </>
    );
}

function CropMap({ crop, source, onChange, gesture }: { crop: ColorCrop; source: ColorSource; onChange: (crop: ColorCrop) => void; gesture: ColorGesture }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const drag = useRef<{ crop: ColorCrop; startX: number; startY: number } | undefined>(undefined);
    const { width, height } = mediaSize(source);
    const { x, y, width: regionWidth, height: regionHeight } = cropGeometry(width, height, crop);
    useEffect(() => {
        const ctx = canvas.current?.getContext("2d");
        if (ctx) ctx.drawImage(source, 0, 0, ctx.canvas.width, ctx.canvas.height);
    }, [source]);
    return (
        <div className="design-color-crop-map" style={{ aspectRatio: width / height }}>
            <canvas ref={canvas} width={320} height={Math.max(1, Math.round((320 * height) / width))} aria-hidden="true" />
            <div
                aria-hidden="true"
                className="design-color-crop-region"
                style={{ left: `${(x / width) * 100}%`, top: `${(y / height) * 100}%`, width: `${(regionWidth / width) * 100}%`, height: `${(regionHeight / height) * 100}%` }}
                onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    gesture.begin();
                    const edit = { ...crop, x: x / width, y: y / height, width: regionWidth / width, height: regionHeight / height };
                    if (edit.width < 0.02 || edit.height < 0.02) {
                        gesture.end();
                        return;
                    }
                    drag.current = { crop: edit, startX: event.clientX, startY: event.clientY };
                    event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                    if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                    const rect = event.currentTarget.parentElement!.getBoundingClientRect();
                    const { crop: initial, startX, startY } = drag.current;
                    const x = limit(initial.x + (event.clientX - startX) / rect.width, 0, 1 - initial.width);
                    const y = limit(initial.y + (event.clientY - startY) / rect.height, 0, 1 - initial.height);
                    onChange({ ...initial, x, y });
                }}
                onLostPointerCapture={() => {
                    drag.current = undefined;
                    gesture.end();
                }}
            />
        </div>
    );
}

function CropControls({ crop, onChange, gesture, source }: { crop: ColorCrop; onChange: (crop: ColorCrop) => void; gesture: ColorGesture; source?: ColorSource }) {
    const rotate = (step: number) => onChange({ ...crop, rotation: ((crop.rotation + step + 360) % 360) as ColorCrop["rotation"] });
    return (
        <>
            <label className="design-color-select">
                <span>裁剪比例</span>
                <Select
                    aria-label="裁剪比例"
                    options={Object.entries(CROP_RATIOS).map(([value, label]) => ({ value, label }))}
                    value={crop.ratio}
                    onChange={(ratio: ColorCrop["ratio"]) => onChange({ ...crop, ratio })}
                    classNames={{ popup: { root: "mona-dark-select-popup" } }}
                />
            </label>
            {source && <CropMap source={source} crop={crop} onChange={onChange} gesture={gesture} />}
            <div className="design-color-inline">
                <Button size="small" title="向左旋转 90°" aria-label="向左旋转 90°" icon={<RotateCcw size={14} />} onClick={() => rotate(-90)} />
                <Button size="small" title="向右旋转 90°" aria-label="向右旋转 90°" icon={<RotateCw size={14} />} onClick={() => rotate(90)} />
                <Button size="small" aria-pressed={crop.flipH} title="水平翻转" aria-label="水平翻转" icon={<FlipHorizontal2 size={14} />} onClick={() => onChange({ ...crop, flipH: !crop.flipH })} />
                <Button size="small" aria-pressed={crop.flipV} title="垂直翻转" aria-label="垂直翻转" icon={<FlipVertical2 size={14} />} onClick={() => onChange({ ...crop, flipV: !crop.flipV })} />
                <Button size="small" onClick={() => onChange(DEFAULT_COLOR_GRADING.crop)}>
                    重置裁剪
                </Button>
            </div>
            <ColorRange label="横向位置" min={0} max={Math.max(0, 100 - crop.width * 100)} value={crop.x * 100} step={0.1} unit="%" gesture={gesture} onChange={(value) => onChange({ ...crop, x: limit(value / 100, 0, 1 - crop.width) })} />
            <ColorRange label="纵向位置" min={0} max={Math.max(0, 100 - crop.height * 100)} value={crop.y * 100} step={0.1} unit="%" gesture={gesture} onChange={(value) => onChange({ ...crop, y: limit(value / 100, 0, 1 - crop.height) })} />
            <ColorRange label="裁剪宽度" min={2} max={100 - crop.x * 100} value={crop.width * 100} step={0.1} unit="%" gesture={gesture} onChange={(value) => onChange({ ...crop, width: limit(value / 100, 0.02, 1 - crop.x) })} />
            <ColorRange label="裁剪高度" min={2} max={100 - crop.y * 100} value={crop.height * 100} step={0.1} unit="%" gesture={gesture} onChange={(value) => onChange({ ...crop, height: limit(value / 100, 0.02, 1 - crop.y) })} />
        </>
    );
}

const CURVE_COLORS = { rgb: "var(--user-ink)", r: "hsl(5 78% 57%)", g: "hsl(137 54% 42%)", b: "hsl(216 86% 59%)" } as const;

export function ColorControls({
    params,
    update,
    gesture,
    source,
    customLut,
    importLut,
}: {
    params: ColorGradingParams;
    update: (params: ColorGradingParams) => void;
    gesture: ColorGesture;
    source?: ColorSource;
    customLut?: string;
    importLut: () => void;
}) {
    const [wheel, setWheel] = useState<keyof typeof WHEELS>("lift");
    const [curve, setCurve] = useState<(typeof CURVE_CHANNELS)[number]>("rgb");
    const [hue, setHue] = useState<(typeof HUE_CHANNELS)[number]["key"]>("red");
    const adjustWheel = (next: ColorGradingParams["wheels"][keyof typeof WHEELS]) => update({ ...params, wheels: { ...params.wheels, [wheel]: next } });
    const selectedWheel = params.wheels[wheel];
    const chooseCurve = (next: CurvePoint[]) => update({ ...params, curves: { ...params.curves, [curve]: next } });
    return (
        <>
            <ColorSection title="基础" expanded>
                <div className="design-color-field-heading">明暗</div>
                {BASIC_CONTROLS.map(({ key, label, min, max, step }, index) => {
                    const Icon = basicIcons[key];
                    return (
                        <div className="design-color-field-row" key={key}>
                            {index === 4 && <div className="design-color-field-heading">色彩</div>}
                            <ColorRange
                                icon={<Icon size={13} aria-hidden="true" />}
                                label={label}
                                min={min}
                                max={max}
                                step={step}
                                unit={key === "exposure" ? " EV" : ""}
                                trackKind={key === "temperature" ? "temp" : key === "tint" ? "tint" : key === "saturation" ? "saturation" : "default"}
                                value={params.basic[key]}
                                gesture={gesture}
                                onChange={(value) => update({ ...params, basic: { ...params.basic, [key]: value } })}
                            />
                        </div>
                    );
                })}
                <Button size="small" type="text" icon={<RotateCcw size={13} />} onClick={() => update({ ...params, basic: DEFAULT_COLOR_GRADING.basic })}>
                    重置此组
                </Button>
            </ColorSection>
            <ColorSection title="色轮">
                <Select aria-label="选取色轮范围" value={wheel} onChange={setWheel} options={Object.entries(WHEELS).map(([value, label]) => ({ value, label }))} classNames={{ popup: { root: "mona-dark-select-popup" } }} />
                <ColorWheel gesture={gesture} value={selectedWheel.rgb} onChange={(rgb) => adjustWheel({ ...selectedWheel, rgb })} />
                {(["红通道", "绿通道", "蓝通道"] as const).map((label, index) => (
                    <ColorRange
                        key={label}
                        label={label}
                        min={-100}
                        max={100}
                        value={selectedWheel.rgb[index]!}
                        gesture={gesture}
                        onChange={(value) => {
                            const rgb = [...selectedWheel.rgb] as RGB;
                            rgb[index] = value;
                            adjustWheel({ ...selectedWheel, rgb });
                        }}
                    />
                ))}
                <ColorRange label="亮度" min={-100} max={100} value={selectedWheel.light} gesture={gesture} onChange={(light) => adjustWheel({ ...selectedWheel, light })} />
            </ColorSection>
            <ColorSection title="曲线">
                <div className="design-color-inline">
                    {CURVE_CHANNELS.map((channel) => (
                        <Button size="small" key={channel} aria-pressed={curve === channel} onClick={() => setCurve(channel)}>
                            {channel.toUpperCase()}
                        </Button>
                    ))}
                    <Button size="small" type="text" icon={<ArrowDownUp size={13} />} onClick={() => chooseCurve(DEFAULT_COLOR_GRADING.curves[curve])}>
                        恢复直线
                    </Button>
                </div>
                <CurveEditor key={curve} points={params.curves[curve]} change={chooseCurve} gesture={gesture} color={CURVE_COLORS[curve]} />
            </ColorSection>
            <ColorSection title="HSL">
                <div className="design-color-hues">
                    {HUE_CHANNELS.map(({ key, label, angle }) => (
                        <button type="button" key={key} aria-label={label} aria-pressed={hue === key} title={label} style={{ "--design-color-swatch": `hsl(${angle} 70% 52%)` } as CSSProperties} onClick={() => setHue(key)} />
                    ))}
                </div>
                {(
                    [
                        { key: "hue", label: "色相", max: 180, unit: "°" },
                        { key: "saturation", label: "饱和度", max: 100, unit: "" },
                        { key: "lightness", label: "明度", max: 100, unit: "" },
                    ] as const
                ).map(({ key, label, max, unit }) => (
                    <ColorRange
                        key={key}
                        label={`${HUE_CHANNELS.find((channel) => channel.key === hue)!.label} · ${label}`}
                        min={-max}
                        max={max}
                        value={params.hsl[hue][key]}
                        unit={unit}
                        gesture={gesture}
                        onChange={(value) => update({ ...params, hsl: { ...params.hsl, [hue]: { ...params.hsl[hue], [key]: value } } })}
                    />
                ))}
            </ColorSection>
            <ColorSection title="LUT">
                <Select
                    aria-label="LUT 预设"
                    value={params.lut.preset}
                    onChange={(preset: ColorGradingParams["lut"]["preset"]) => update({ ...params, lut: { ...params.lut, preset } })}
                    options={Object.entries(LUT_PRESETS)
                        .filter(([value]) => value !== "custom" || Boolean(customLut))
                        .map(([value, label]) => ({ value, label: value === "custom" ? customLut : label }))}
                    classNames={{ popup: { root: "mona-dark-select-popup" } }}
                />
                <Button icon={<Upload size={14} />} onClick={importLut}>
                    导入 .cube 文件
                </Button>
                <ColorRange label="强度" min={0} max={100} value={params.lut.strength} unit="%" gesture={gesture} onChange={(strength) => update({ ...params, lut: { ...params.lut, strength } })} />
            </ColorSection>
            <ColorSection title="裁剪与旋转">
                <CropControls crop={params.crop} source={source} gesture={gesture} onChange={(crop) => update({ ...params, crop })} />
            </ColorSection>
        </>
    );
}
