import { type ImageParameter, imageParameterAccepts, type ImageParameterValue } from "@/lib/image-parameters";
import { type RealtimeParams, type RealtimePoint, type RealtimeProject, type RealtimeShape, realtimeSize } from "./realtime-model";

export function realtimeModelParameters(params: RealtimeParams, parameters: readonly ImageParameter[], seed: number) {
    const values: Record<string, ImageParameterValue> = {};
    const seedField = parameters.find((field) => field.enabled !== false && /^(seed|random_seed)$/i.test(field.name));
    const strengthField = parameters.find((field) => field.enabled !== false && /^(strength|denoising_strength|denoise)$/i.test(field.name));
    if (seedField) {
        if (!imageParameterAccepts(seedField, seed)) throw new Error(`当前模型的种子须在 ${seedField.min ?? 0}–${seedField.max ?? 2_147_483_647} 之间。`);
        values[seedField.name] = seed;
    }
    if (strengthField) {
        let value = params.strength * (strengthField.max !== undefined && strengthField.max <= 1 ? 0.01 : 1);
        if (strengthField.step) value = Number(((strengthField.min ?? 0) + Math.round((value - (strengthField.min ?? 0)) / strengthField.step) * strengthField.step).toFixed(8));
        if (!imageParameterAccepts(strengthField, value)) throw new Error("当前重绘强度超出模型支持范围，请调整后重试。");
        values[strengthField.name] = value;
    }
    return { values, seedSupported: Boolean(seedField), strengthSupported: Boolean(strengthField) };
}

export function realtimeHit(shapes: readonly RealtimeShape[], point: RealtimePoint) {
    for (let index = shapes.length - 1; index >= 0; index--) {
        const shape = shapes[index]!;
        const bounds = shapeBounds(shape),
            padding = Math.max(shape.width / 2, 8);
        if (point.x >= bounds.left - padding && point.x <= bounds.right + padding && point.y >= bounds.top - padding && point.y <= bounds.bottom + padding) return shape.id;
    }
    return undefined;
}

function shapeBounds(shape: RealtimeShape) {
    let left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity;
    for (const point of shape.points) {
        left = Math.min(left, point.x);
        right = Math.max(right, point.x);
        top = Math.min(top, point.y);
        bottom = Math.max(bottom, point.y);
    }
    return { left, right, top, bottom };
}

function drawShape(context: CanvasRenderingContext2D, shape: RealtimeShape) {
    const start = shape.points[0];
    if (!start) return;
    const end = shape.points[shape.points.length - 1]!;
    context.save();
    context.strokeStyle = shape.color;
    context.fillStyle = shape.color;
    context.lineWidth = shape.width;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.globalCompositeOperation = shape.type === "eraser" ? "destination-out" : "source-over";
    context.beginPath();
    if (shape.type === "rect") context.rect(start.x, start.y, end.x - start.x, end.y - start.y);
    else if (shape.type === "circle") context.ellipse((start.x + end.x) / 2, (start.y + end.y) / 2, Math.abs(end.x - start.x) / 2, Math.abs(end.y - start.y) / 2, 0, 0, Math.PI * 2);
    else {
        context.moveTo(start.x, start.y);
        for (const point of shape.points.slice(1)) context.lineTo(point.x, point.y);
        if (shape.points.length === 1) {
            context.arc(start.x, start.y, shape.width / 2, 0, Math.PI * 2);
            context.fill();
        }
    }
    context.stroke();
    context.restore();
}

export function drawRealtimeCanvas(canvas: HTMLCanvasElement, state: RealtimeProject, base?: HTMLImageElement, draft?: RealtimeShape, selected?: string) {
    const { width, height } = realtimeSize(state.params.ratio);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("浏览器无法创建 2D 绘图画布。");
    context.fillStyle = state.background;
    context.fillRect(0, 0, width, height);
    if (base) {
        const scale = Math.min(width / base.naturalWidth, height / base.naturalHeight);
        const w = base.naturalWidth * scale,
            h = base.naturalHeight * scale;
        context.drawImage(base, (width - w) / 2, (height - h) / 2, w, h);
    }
    // Erasing removes paint from this layer and keeps the imported source intact.
    const paint = document.createElement("canvas");
    paint.width = width;
    paint.height = height;
    const layer = paint.getContext("2d");
    if (!layer) throw new Error("浏览器无法创建笔触图层。");
    for (const shape of state.shapes) drawShape(layer, shape);
    if (draft) drawShape(layer, draft);
    context.drawImage(paint, 0, 0);
    const shape = state.shapes.find((entry) => entry.id === selected);
    if (shape) {
        const bounds = shapeBounds(shape),
            padding = shape.width / 2 + 5;
        context.save();
        context.strokeStyle = state.background.toLowerCase() === "#ffffff" ? "#333333" : "#ffffff";
        context.lineWidth = 2;
        context.setLineDash([8, 6]);
        context.strokeRect(bounds.left - padding, bounds.top - padding, bounds.right - bounds.left + padding * 2, bounds.bottom - bounds.top + padding * 2);
        context.restore();
    }
}

export function realtimeCanvasBlob(canvas: HTMLCanvasElement, signal?: AbortSignal) {
    return new Promise<Blob>((resolve, reject) => {
        signal?.throwIfAborted();
        canvas.toBlob((blob) => (signal?.aborted ? reject(signal.reason) : blob ? resolve(blob) : reject(new Error("画布导出失败。"))), "image/png");
    });
}
