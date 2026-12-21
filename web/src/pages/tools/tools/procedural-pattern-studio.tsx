import { Button } from "antd";
import { Shuffle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

export type PatternToolId =
    | "concentric-circle"
    | "halftone-dots"
    | "hud-lines"
    | "scale-circle"
    | "barcode"
    | "waveTexture"
    | "linePattern"
    | "dot-matrix"
    | "polygon-grid"
    | "contour"
    | "normal-shape"
    | "nested-polygons"
    | "globe-sphere"
    | "square-grid"
    | "rays"
    | "y2k-ring"
    | "ring-array";

type PatternMeta = { title: string; description: string; defaultDensity: number; defaultStroke: number; defaultParam3Label: string; defaultParam3: number };

const PATTERN_META: Record<PatternToolId, PatternMeta> = {
    "concentric-circle": { title: "同心圆", description: "调整圆环数量、描边与色彩渐变，制作环形图案。", defaultDensity: 14, defaultStroke: 3, defaultParam3Label: "离心偏移", defaultParam3: 0 },
    "halftone-dots": { title: "半调波点", description: "用渐变或上传图片生成半调网点纹理。", defaultDensity: 24, defaultStroke: 4, defaultParam3Label: "角度旋转", defaultParam3: 15 },
    "hud-lines": { title: "HUD 线条", description: "组合科技圆弧、缺口与刻度，绘制 HUD 界面图形。", defaultDensity: 8, defaultStroke: 2, defaultParam3Label: "缺口比例", defaultParam3: 35 },
    "scale-circle": { title: "刻度圆", description: "生成放射刻度，调整波浪节奏与内外半径。", defaultDensity: 72, defaultStroke: 2, defaultParam3Label: "波浪调制", defaultParam3: 45 },
    barcode: { title: "条形码", description: "制作条码风格的黑白条带与装饰纹理。", defaultDensity: 56, defaultStroke: 3, defaultParam3Label: "疏密变化", defaultParam3: 50 },
    waveTexture: { title: "波浪纹理", description: "叠加正弦波浪线条，调整频率、振幅与渐变色。", defaultDensity: 22, defaultStroke: 2, defaultParam3Label: "波幅强度", defaultParam3: 48 },
    linePattern: { title: "重复线条", description: "排列横线、竖线和斜线，制作极简重复纹样。", defaultDensity: 28, defaultStroke: 3, defaultParam3Label: "倾斜角度", defaultParam3: 45 },
    "dot-matrix": { title: "点阵", description: "调整点阵行列排列，支持直接在画布点击切换点位。", defaultDensity: 16, defaultStroke: 4, defaultParam3Label: "点径比例", defaultParam3: 55 },
    "polygon-grid": { title: "多边形网格", description: "在六边形与三角形网格中生成规则几何纹理。", defaultDensity: 10, defaultStroke: 2, defaultParam3Label: "填充比例", defaultParam3: 40 },
    contour: { title: "等高线", description: "程序化生成地形轮廓等高线与层级过渡。", defaultDensity: 14, defaultStroke: 2, defaultParam3Label: "地形复杂度", defaultParam3: 45 },
    "normal-shape": { title: "常见图形", description: "用箭头、十字、斜杆与菱形排列成可平铺图形。", defaultDensity: 10, defaultStroke: 3, defaultParam3Label: "图形切换", defaultParam3: 25 },
    "nested-polygons": { title: "嵌套多边形", description: "由外向内嵌套多边形，逐圈旋转并做颜色过渡。", defaultDensity: 16, defaultStroke: 2, defaultParam3Label: "逐圈旋转", defaultParam3: 18 },
    "globe-sphere": { title: "经纬球", description: "绘制 3D 线框椭球，调整经线、纬线与倾斜角。", defaultDensity: 12, defaultStroke: 2, defaultParam3Label: "俯仰倾角", defaultParam3: 24 },
    "square-grid": { title: "方形网格", description: "带对角线与角标的方格，点击单元格即可填充或取消。", defaultDensity: 10, defaultStroke: 2, defaultParam3Label: "对角线强度", defaultParam3: 50 },
    rays: { title: "射线", description: "从中心发出放射细线或扇区，点击画布可切换隐藏单条射线。", defaultDensity: 36, defaultStroke: 3, defaultParam3Label: "内空半径", defaultParam3: 22 },
    "y2k-ring": { title: "星环", description: "组合椭圆轨道、四芒星与伴星，打造 Y2K 潮流视觉。", defaultDensity: 4, defaultStroke: 3, defaultParam3Label: "轨道倾角", defaultParam3: 28 },
    "ring-array": { title: "环形排列", description: "沿圆周排列几何元素，调整螺旋、尺寸递变与首尾渐变。", defaultDensity: 24, defaultStroke: 3, defaultParam3Label: "螺旋扩张", defaultParam3: 20 },
};

function hash(n: number) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
}

function lerpHex(a: string, b: string, t: number) {
    const ca = a.replace("#", "");
    const cb = b.replace("#", "");
    const r1 = parseInt(ca.slice(0, 2), 16) || 0;
    const g1 = parseInt(ca.slice(2, 4), 16) || 0;
    const b1 = parseInt(ca.slice(4, 6), 16) || 0;
    const r2 = parseInt(cb.slice(0, 2), 16) || 0;
    const g2 = parseInt(cb.slice(2, 4), 16) || 0;
    const b2 = parseInt(cb.slice(4, 6), 16) || 0;
    return `rgb(${Math.round(r1 + (r2 - r1) * t)}, ${Math.round(g1 + (g2 - g1) * t)}, ${Math.round(b1 + (b2 - b1) * t)})`;
}

function drawFourPointStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    const inner = r * 0.24;
    for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        const rad = i % 2 === 0 ? r : inner;
        const x = cx + Math.cos(angle) * rad;
        const y = cy + Math.sin(angle) * rad;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function renderPattern(
    canvas: HTMLCanvasElement,
    patternId: PatternToolId,
    opts: {
        size: number;
        density: number;
        strokeWidth: number;
        param3: number;
        seed: number;
        bgColor: string;
        fgColor: string;
        accentColor: string;
        transparentBg: boolean;
        toggledSet: Set<string>;
        halftoneSource?: HTMLImageElement | null;
    },
) {
    const { size, density, strokeWidth, param3, seed, bgColor, fgColor, accentColor, transparentBg, toggledSet, halftoneSource } = opts;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, size, size);
    if (!transparentBg) {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, size, size);
    }

    const cx = size / 2;
    const cy = size / 2;
    const maxR = size * 0.44;
    const sw = Math.max(1, strokeWidth * (size / 800));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    switch (patternId) {
        case "concentric-circle": {
            const rings = Math.max(2, density);
            const drift = ((param3 - 50) / 50) * size * 0.14;
            for (let i = 1; i <= rings; i++) {
                const t = i / rings;
                ctx.strokeStyle = lerpHex(fgColor, accentColor, t);
                ctx.lineWidth = sw;
                ctx.beginPath();
                ctx.arc(cx + drift * (1 - t), cy, maxR * t, 0, Math.PI * 2);
                ctx.stroke();
            }
            break;
        }
        case "halftone-dots": {
            const cols = Math.max(6, density);
            const cell = size / cols;
            let imgPixels: Uint8ClampedArray | null = null;
            if (halftoneSource) {
                const sample = document.createElement("canvas");
                sample.width = cols;
                sample.height = cols;
                const sctx = sample.getContext("2d", { willReadFrequently: true });
                if (sctx) {
                    sctx.drawImage(halftoneSource, 0, 0, cols, cols);
                    imgPixels = sctx.getImageData(0, 0, cols, cols).data;
                }
            }
            const angleRad = (param3 * Math.PI) / 180;
            for (let y = 0; y < cols; y++) {
                for (let x = 0; x < cols; x++) {
                    const px = (x + 0.5) * cell;
                    const py = (y + 0.5) * cell;
                    let weight: number;
                    if (imgPixels) {
                        const idx = (y * cols + x) * 4;
                        const luma = (0.299 * imgPixels[idx]! + 0.587 * imgPixels[idx + 1]! + 0.114 * imgPixels[idx + 2]!) / 255;
                        weight = 1 - luma;
                    } else {
                        const rx = (x / cols - 0.5) * Math.cos(angleRad) - (y / cols - 0.5) * Math.sin(angleRad) + 0.5;
                        weight = Math.max(0.08, Math.min(1, rx));
                    }
                    const r = cell * 0.46 * weight;
                    if (r < 0.6) continue;
                    ctx.fillStyle = lerpHex(fgColor, accentColor, y / cols);
                    ctx.beginPath();
                    ctx.arc(px, py, r, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
            break;
        }
        case "hud-lines": {
            const rings = Math.max(3, density);
            const gapRatio = Math.max(0.1, param3 / 100);
            for (let i = 1; i <= rings; i++) {
                const t = i / rings;
                const r = maxR * (0.2 + 0.8 * t);
                const segs = 2 + Math.floor(hash(i * 11 + seed) * 4);
                ctx.strokeStyle = i % 2 === 0 ? accentColor : fgColor;
                ctx.lineWidth = i % 3 === 0 ? sw * 2.2 : sw;
                for (let s = 0; s < segs; s++) {
                    const start = (s / segs) * Math.PI * 2 + hash(i + s * 7 + seed) * 0.6;
                    const span = ((Math.PI * 2) / segs) * (1 - gapRatio * 0.65);
                    ctx.beginPath();
                    ctx.arc(cx, cy, r, start, start + span);
                    ctx.stroke();
                }
            }
            // Crosshair ticks
            ctx.strokeStyle = fgColor;
            ctx.lineWidth = sw * 0.8;
            ctx.beginPath();
            ctx.moveTo(cx - maxR * 1.06, cy);
            ctx.lineTo(cx - maxR * 0.88, cy);
            ctx.moveTo(cx + maxR * 0.88, cy);
            ctx.lineTo(cx + maxR * 1.06, cy);
            ctx.moveTo(cx, cy - maxR * 1.06);
            ctx.lineTo(cx, cy - maxR * 0.88);
            ctx.moveTo(cx, cy + maxR * 0.88);
            ctx.lineTo(cx, cy + maxR * 1.06);
            ctx.stroke();
            break;
        }
        case "scale-circle": {
            const ticks = Math.max(16, density * 2);
            const waveAmp = (param3 / 100) * maxR * 0.35;
            const innerR = maxR * 0.56;
            for (let i = 0; i < ticks; i++) {
                const a = (i / ticks) * Math.PI * 2;
                const mod = (Math.sin(a * 5 + seed) * 0.5 + 0.5) * waveAmp;
                const len = (i % 6 === 0 ? maxR * 0.16 : maxR * 0.08) + mod;
                ctx.strokeStyle = lerpHex(fgColor, accentColor, i / ticks);
                ctx.lineWidth = i % 6 === 0 ? sw * 1.6 : sw;
                ctx.beginPath();
                ctx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
                ctx.lineTo(cx + Math.cos(a) * (innerR + len), cy + Math.sin(a) * (innerR + len));
                ctx.stroke();
            }
            break;
        }
        case "barcode": {
            const bars = Math.max(12, density);
            const pad = size * 0.1;
            const usableW = size - pad * 2;
            const usableH = size - pad * 2;
            let cursor = pad;
            let idx = 0;
            while (cursor < pad + usableW && idx < bars * 3) {
                const hVal = hash(idx * 17 + seed * 3);
                const w = (usableW / bars) * (0.35 + hVal * (0.4 + param3 / 60));
                if (idx % 2 === 0) {
                    ctx.fillStyle = hVal > 0.72 ? accentColor : fgColor;
                    ctx.fillRect(cursor, pad, Math.min(w, pad + usableW - cursor), usableH);
                }
                cursor += w;
                idx++;
            }
            break;
        }
        case "waveTexture": {
            const lines = Math.max(6, density);
            const amp = (param3 / 100) * (size * 0.12);
            const pad = size * 0.08;
            for (let i = 0; i < lines; i++) {
                const t = i / Math.max(1, lines - 1);
                const baseY = pad + t * (size - pad * 2);
                ctx.strokeStyle = lerpHex(fgColor, accentColor, t);
                ctx.lineWidth = sw;
                ctx.beginPath();
                for (let x = 0; x <= size; x += 6) {
                    const y = baseY + Math.sin((x / size) * Math.PI * (3 + (seed % 4)) + i * 0.35) * amp;
                    if (x === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                ctx.stroke();
            }
            break;
        }
        case "linePattern": {
            const count = Math.max(6, density);
            const angle = (param3 * Math.PI) / 180;
            const diag = Math.hypot(size, size);
            const step = diag / count;
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(angle);
            for (let i = -count; i <= count; i++) {
                const t = (i + count) / (count * 2);
                ctx.strokeStyle = lerpHex(fgColor, accentColor, t);
                ctx.lineWidth = sw;
                ctx.beginPath();
                ctx.moveTo(-diag, i * step);
                ctx.lineTo(diag, i * step);
                ctx.stroke();
            }
            ctx.restore();
            break;
        }
        case "dot-matrix": {
            const n = Math.max(4, Math.min(32, density));
            const cell = size / n;
            const r = cell * 0.44 * Math.max(0.15, param3 / 100);
            for (let row = 0; row < n; row++) {
                for (let col = 0; col < n; col++) {
                    const key = `${col},${row}`;
                    if (toggledSet.has(key)) continue;
                    ctx.fillStyle = lerpHex(fgColor, accentColor, (col + row) / (n * 2));
                    ctx.beginPath();
                    ctx.arc((col + 0.5) * cell, (row + 0.5) * cell, r, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
            break;
        }
        case "polygon-grid": {
            const cols = Math.max(4, density);
            const r = size / (cols * 1.55);
            const dx = r * 1.5;
            const dy = r * Math.sqrt(3);
            const fillRatio = param3 / 100;
            for (let row = -1; row < size / dy + 2; row++) {
                for (let col = -1; col < size / dx + 2; col++) {
                    const x = col * dx;
                    const y = row * dy + (col % 2 === 0 ? 0 : dy / 2);
                    ctx.beginPath();
                    for (let k = 0; k < 6; k++) {
                        const a = (k * Math.PI) / 3;
                        const vx = x + Math.cos(a) * r;
                        const vy = y + Math.sin(a) * r;
                        if (k === 0) ctx.moveTo(vx, vy);
                        else ctx.lineTo(vx, vy);
                    }
                    ctx.closePath();
                    if (hash(col * 31 + row * 17 + seed) < fillRatio) {
                        ctx.fillStyle = lerpHex(fgColor, accentColor, hash(col + row * 13 + seed));
                        ctx.fill();
                    }
                    ctx.strokeStyle = fgColor;
                    ctx.lineWidth = sw;
                    ctx.stroke();
                }
            }
            break;
        }
        case "contour": {
            const levels = Math.max(5, density);
            const freq = 1.6 + (param3 / 100) * 3.5;
            const res = 72;
            const step = size / res;
            const field = new Float32Array((res + 1) * (res + 1));
            for (let y = 0; y <= res; y++) {
                for (let x = 0; x <= res; x++) {
                    const nx = (x / res) * freq;
                    const ny = (y / res) * freq;
                    const val = Math.sin(nx * 2.1 + seed) * Math.cos(ny * 1.9 - seed * 0.7) * 0.5 + Math.sin((nx + ny) * 1.4 + seed * 1.3) * 0.35 + Math.cos(Math.hypot(nx - freq * 0.5, ny - freq * 0.5) * 2.6) * 0.35;
                    field[y * (res + 1) + x] = (val + 1.2) / 2.4;
                }
            }
            for (let lv = 1; lv < levels; lv++) {
                const iso = lv / levels;
                ctx.strokeStyle = lerpHex(fgColor, accentColor, iso);
                ctx.lineWidth = sw;
                ctx.beginPath();
                for (let y = 0; y < res; y++) {
                    for (let x = 0; x < res; x++) {
                        const v00 = field[y * (res + 1) + x]!;
                        const v10 = field[y * (res + 1) + x + 1]!;
                        const v01 = field[(y + 1) * (res + 1) + x]!;
                        const v11 = field[(y + 1) * (res + 1) + x + 1]!;
                        const pts: Array<[number, number]> = [];
                        if (v00 < iso !== v10 < iso) pts.push([(x + (iso - v00) / (v10 - v00)) * step, y * step]);
                        if (v10 < iso !== v11 < iso) pts.push([(x + 1) * step, (y + (iso - v10) / (v11 - v10)) * step]);
                        if (v01 < iso !== v11 < iso) pts.push([(x + (iso - v01) / (v11 - v01)) * step, (y + 1) * step]);
                        if (v00 < iso !== v01 < iso) pts.push([x * step, (y + (iso - v00) / (v01 - v00)) * step]);
                        if (pts.length >= 2) {
                            ctx.moveTo(pts[0]![0], pts[0]![1]);
                            ctx.lineTo(pts[1]![0], pts[1]![1]);
                        }
                    }
                }
                ctx.stroke();
            }
            break;
        }
        case "normal-shape": {
            const n = Math.max(4, density);
            const cell = size / n;
            const kind = Math.floor((param3 / 100) * 4) % 4; // 0: plus, 1: slash, 2: chevron, 3: diamond
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    const x = (c + 0.5) * cell;
                    const y = (r + 0.5) * cell;
                    const rad = cell * 0.28;
                    ctx.strokeStyle = lerpHex(fgColor, accentColor, (r + c) / (n * 2));
                    ctx.lineWidth = sw;
                    ctx.beginPath();
                    if (kind === 0) {
                        ctx.moveTo(x - rad, y);
                        ctx.lineTo(x + rad, y);
                        ctx.moveTo(x, y - rad);
                        ctx.lineTo(x, y + rad);
                    } else if (kind === 1) {
                        ctx.moveTo(x - rad, y + rad);
                        ctx.lineTo(x + rad, y - rad);
                    } else if (kind === 2) {
                        ctx.moveTo(x - rad, y + rad * 0.4);
                        ctx.lineTo(x, y - rad * 0.6);
                        ctx.lineTo(x + rad, y + rad * 0.4);
                    } else {
                        ctx.moveTo(x, y - rad);
                        ctx.lineTo(x + rad, y);
                        ctx.lineTo(x, y + rad);
                        ctx.lineTo(x - rad, y);
                        ctx.closePath();
                    }
                    ctx.stroke();
                }
            }
            break;
        }
        case "nested-polygons": {
            const rings = Math.max(3, density);
            const sides = 3 + (seed % 6);
            const twist = ((param3 - 50) / 50) * 0.22;
            for (let i = 1; i <= rings; i++) {
                const t = i / rings;
                const r = maxR * t;
                const rot = i * twist;
                ctx.strokeStyle = lerpHex(fgColor, accentColor, t);
                ctx.lineWidth = sw;
                ctx.beginPath();
                for (let k = 0; k <= sides; k++) {
                    const a = rot + (k / sides) * Math.PI * 2;
                    const px = cx + Math.cos(a) * r;
                    const py = cy + Math.sin(a) * r;
                    if (k === 0) ctx.moveTo(px, py);
                    else ctx.lineTo(px, py);
                }
                ctx.stroke();
            }
            break;
        }
        case "globe-sphere": {
            const lines = Math.max(4, density);
            const tilt = ((param3 - 50) / 50) * 0.85;
            ctx.strokeStyle = fgColor;
            ctx.lineWidth = sw * 1.25;
            ctx.beginPath();
            ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
            ctx.stroke();

            // Latitudes
            for (let i = 1; i < lines; i++) {
                const t = i / lines;
                const lat = (t - 0.5) * Math.PI;
                const ry = Math.cos(lat) * maxR * Math.max(0.14, Math.abs(Math.sin(tilt)) * 0.42 + 0.16);
                const rx = Math.cos(lat) * maxR;
                const py = cy + Math.sin(lat) * maxR;
                ctx.strokeStyle = lerpHex(fgColor, accentColor, t);
                ctx.lineWidth = sw;
                ctx.beginPath();
                ctx.ellipse(cx, py, rx, ry, 0, 0, Math.PI * 2);
                ctx.stroke();
            }
            // Longitudes
            for (let i = 0; i < lines; i++) {
                const t = i / lines;
                const rx = Math.abs(Math.cos(t * Math.PI)) * maxR;
                ctx.strokeStyle = lerpHex(accentColor, fgColor, t);
                ctx.lineWidth = sw;
                ctx.beginPath();
                ctx.ellipse(cx, cy, rx, maxR, 0, 0, Math.PI * 2);
                ctx.stroke();
            }
            break;
        }
        case "square-grid": {
            const n = Math.max(3, Math.min(24, density));
            const cell = size / n;
            const showDiag = param3 > 25;
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    const x = c * cell;
                    const y = r * cell;
                    const key = `${c},${r}`;
                    if (toggledSet.has(key)) {
                        ctx.fillStyle = accentColor;
                        ctx.fillRect(x, y, cell, cell);
                    }
                    ctx.strokeStyle = fgColor;
                    ctx.lineWidth = sw;
                    ctx.strokeRect(x, y, cell, cell);
                    if (showDiag) {
                        ctx.save();
                        ctx.globalAlpha = 0.28;
                        ctx.beginPath();
                        ctx.moveTo(x, y);
                        ctx.lineTo(x + cell, y + cell);
                        ctx.stroke();
                        ctx.restore();
                    }
                }
            }
            break;
        }
        case "rays": {
            const count = Math.max(6, density);
            const innerR = (param3 / 100) * maxR * 0.7;
            for (let i = 0; i < count; i++) {
                if (toggledSet.has(String(i))) continue;
                const a = (i / count) * Math.PI * 2;
                ctx.strokeStyle = lerpHex(fgColor, accentColor, i / count);
                ctx.lineWidth = sw;
                ctx.beginPath();
                ctx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
                ctx.lineTo(cx + Math.cos(a) * maxR * 1.15, cy + Math.sin(a) * maxR * 1.15);
                ctx.stroke();
            }
            break;
        }
        case "y2k-ring": {
            const rings = Math.max(1, Math.min(8, density));
            const tilt = ((param3 - 50) / 50) * 1.1;
            for (let i = 0; i < rings; i++) {
                const t = rings === 1 ? 0 : i / (rings - 1);
                ctx.save();
                ctx.translate(cx, cy);
                ctx.rotate(tilt + i * 0.28);
                ctx.strokeStyle = lerpHex(fgColor, accentColor, t);
                ctx.lineWidth = sw * (1.4 - t * 0.4);
                ctx.beginPath();
                ctx.ellipse(0, 0, maxR * (0.95 - t * 0.16), maxR * (0.36 + t * 0.08), 0, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }
            drawFourPointStar(ctx, cx, cy, maxR * 0.34, fgColor);
            drawFourPointStar(ctx, cx + maxR * 0.65, cy - maxR * 0.42, maxR * 0.15, accentColor);
            drawFourPointStar(ctx, cx - maxR * 0.58, cy + maxR * 0.38, maxR * 0.11, accentColor);
            break;
        }
        case "ring-array": {
            const count = Math.max(6, density);
            const spiral = (param3 / 100) * maxR * 0.55;
            for (let i = 0; i < count; i++) {
                const t = i / count;
                const a = t * Math.PI * 2;
                const r = maxR * 0.55 + t * spiral;
                const dotR = (size / 52) * (0.5 + t * 0.9);
                ctx.fillStyle = lerpHex(fgColor, accentColor, t);
                ctx.beginPath();
                ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, dotR, 0, Math.PI * 2);
                ctx.fill();
            }
            break;
        }
    }
}

export function ProceduralPatternStudio({ patternId }: { patternId: PatternToolId }) {
    const meta = PATTERN_META[patternId];
    const [density, setDensity] = useState(meta.defaultDensity);
    const [strokeWidth, setStrokeWidth] = useState(meta.defaultStroke);
    const [param3, setParam3] = useState(meta.defaultParam3);
    const [seed, setSeed] = useState(1);
    const [exportSize, setExportSize] = useState(1024);
    const [bgColor, setBgColor] = useState("#0f172a");
    const [fgColor, setFgColor] = useState("#f8fafc");
    const [accentColor, setAccentColor] = useState("#f97316");
    const [transparentBg, setTransparentBg] = useState(false);
    const [toggledSet, setToggledSet] = useState<Set<string>>(() => new Set());
    const [halftoneImg, setHalftoneImg] = useState<{ img: HTMLImageElement; url: string } | null>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        setDensity(meta.defaultDensity);
        setStrokeWidth(meta.defaultStroke);
        setParam3(meta.defaultParam3);
        setToggledSet(new Set());
    }, [meta.defaultDensity, meta.defaultParam3, meta.defaultStroke, patternId]);

    useEffect(() => {
        return () => {
            if (halftoneImg?.url) URL.revokeObjectURL(halftoneImg.url);
        };
    }, [halftoneImg]);

    useEffect(() => {
        if (!canvasRef.current) return;
        renderPattern(canvasRef.current, patternId, {
            size: 768,
            density,
            strokeWidth,
            param3,
            seed,
            bgColor,
            fgColor,
            accentColor,
            transparentBg,
            toggledSet,
            halftoneSource: halftoneImg?.img,
        });
    }, [accentColor, bgColor, density, fgColor, halftoneImg, param3, patternId, seed, strokeWidth, toggledSet, transparentBg]);

    const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / rect.width;
        const ny = (e.clientY - rect.top) / rect.height;

        if (patternId === "dot-matrix" || patternId === "square-grid") {
            const n = Math.max(3, Math.min(patternId === "dot-matrix" ? 32 : 24, density));
            const col = Math.floor(nx * n);
            const row = Math.floor(ny * n);
            const key = `${col},${row}`;
            setToggledSet((prev) => {
                const next = new Set(prev);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                return next;
            });
        } else if (patternId === "rays") {
            const angle = Math.atan2(ny - 0.5, nx - 0.5);
            const norm = ((angle + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
            const idx = Math.round(norm * Math.max(6, density)) % Math.max(6, density);
            const key = String(idx);
            setToggledSet((prev) => {
                const next = new Set(prev);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                return next;
            });
        }
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        const out = document.createElement("canvas");
        renderPattern(out, patternId, {
            size: exportSize,
            density,
            strokeWidth,
            param3,
            seed,
            bgColor,
            fgColor,
            accentColor,
            transparentBg,
            toggledSet,
            halftoneSource: halftoneImg?.img,
        });
        const blob = await canvasToBlob(out, "image/png");
        return {
            blob,
            filename: `${patternId}-${exportSize}px.png`,
            kind: "image",
            width: exportSize,
            height: exportSize,
        };
    }, [accentColor, bgColor, density, exportSize, fgColor, halftoneImg, param3, patternId, seed, strokeWidth, toggledSet, transparentBg]);

    const interactiveHint =
        patternId === "dot-matrix" ? "提示：直接点击右侧画布上的圆点可开关单个点位" : patternId === "square-grid" ? "提示：直接点击右侧网格单元格可填色或取消" : patternId === "rays" ? "提示：点击右侧任意射线方向可隐藏/恢复该条射线" : null;

    const panel = (
        <>
            {patternId === "halftone-dots" ? (
                <div className="tool-ws-section">
                    <div className="tool-ws-section-label">
                        <span>驱动图片（可选）</span>
                    </div>
                    <ToolUploadDropzone
                        label={halftoneImg ? "更换半调参考图" : "上传图片生成图片半调网点"}
                        hint="留空则按角度生成渐变半调网点"
                        onFiles={async (files) => {
                            if (!files[0]) return;
                            const loaded = await loadImageFromFile(files[0]);
                            setHalftoneImg({ img: loaded.img, url: loaded.url });
                        }}
                    />
                </div>
            ) : null}

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>几何参数</span>
                    <Button size="small" type="text" icon={<Shuffle className="size-3.5" />} onClick={() => setSeed((s) => s + 1)}>
                        随机变化
                    </Button>
                </div>

                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>密度 / 数量</span>
                        <span className="tool-ws-mono">{density}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={3} max={80} value={density} onChange={(e) => setDensity(Number(e.target.value))} />
                </div>

                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>线条 / 元素粗细</span>
                        <span className="tool-ws-mono">{strokeWidth}px</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={1} max={12} step={0.5} value={strokeWidth} onChange={(e) => setStrokeWidth(Number(e.target.value))} />
                </div>

                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>{meta.defaultParam3Label}</span>
                        <span className="tool-ws-mono">{param3}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0} max={100} value={param3} onChange={(e) => setParam3(Number(e.target.value))} />
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>配色与透明底</span>
                </div>
                <div style={{ display: "flex", gap: 14 }}>
                    <label style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, fontSize: 11 }}>
                        <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} style={{ width: 38, height: 26, border: "none", background: "transparent", cursor: "pointer" }} />
                        <span>背景</span>
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, fontSize: 11 }}>
                        <input type="color" value={fgColor} onChange={(e) => setFgColor(e.target.value)} style={{ width: 38, height: 26, border: "none", background: "transparent", cursor: "pointer" }} />
                        <span>主色</span>
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, fontSize: 11 }}>
                        <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} style={{ width: 38, height: 26, border: "none", background: "transparent", cursor: "pointer" }} />
                        <span>渐变色</span>
                    </label>
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginTop: 6, cursor: "pointer" }}>
                    <input type="checkbox" checked={transparentBg} onChange={(e) => setTransparentBg(e.target.checked)} />
                    <span>导出透明背景 PNG</span>
                </label>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>导出分辨率</span>
                </div>
                <div className="tool-ws-choice-grid">
                    {[1024, 2048, 3072].map((dim) => (
                        <button key={dim} type="button" className={`tool-ws-choice-btn${exportSize === dim ? " is-active" : ""}`} onClick={() => setExportSize(dim)}>
                            {dim}px
                        </button>
                    ))}
                </div>
                {interactiveHint ? (
                    <div className="tool-ws-section-hint" style={{ marginTop: 6 }}>
                        {interactiveHint}
                    </div>
                ) : null}
            </div>
        </>
    );

    const stage = (
        <div className="tool-ws-stage-canvas tool-ws-checkerboard" style={{ padding: 20 }}>
            <canvas
                ref={canvasRef}
                onClick={handleCanvasClick}
                style={{
                    maxWidth: "100%",
                    maxHeight: "calc(100vh - 220px)",
                    objectFit: "contain",
                    borderRadius: 10,
                    cursor: interactiveHint ? "pointer" : "default",
                }}
            />
        </div>
    );

    return <ToolWorkspaceShell title={meta.title} description={meta.description} panel={panel} stage={stage} getExportPayload={getExportPayload} exportLabel={`导出 ${exportSize}px PNG`} />;
}
