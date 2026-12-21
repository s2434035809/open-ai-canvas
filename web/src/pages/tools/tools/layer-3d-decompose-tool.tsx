import { writePsd, type Layer, type Psd } from "ag-psd";
import { App, Button, Input, Select, Slider } from "antd";
import { ArrowLeft, Camera, Clock3, Download, Eye, EyeOff, FolderPlus, Image as ImageIcon, KeyRound, Layers, LayoutGrid, LoaderCircle, RefreshCw, RotateCcw, Settings2, Sparkles, Upload, Wand2, ZoomIn } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three-stdlib";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { ModelPicker } from "@/components/model-picker";
import { imageLayerPlannerError, imageLayerPlanningPrompt, parseImageLayerPlan } from "@/lib/canvas/canvas-image-layer-plan";
import { experimentalLayerPrompt, hasUsableLayerTransparency, imageLayerGenerationConfig, imageLayerProviderMetadata, inspectLayerAlpha, layerDecompositionConfig, supportsLayerDecomposition } from "@/lib/canvas/canvas-image-layers";
import { cn } from "@/lib/utils";
import { runBackendGenerationTask } from "@/services/api/generation-task";
import { decomposeImageLayersFal, getLayerDecomposeCapabilities, type LayerDecomposeCapabilities } from "@/services/api/media-tools";
import { uploadImage } from "@/services/image-storage";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { selectableModelsByCapability, useEffectiveConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";
import { saveToolOutputToWorkspace } from "../tool-canvas-handoff";
import { readPreferredToolModel, writePreferredToolModel } from "../tool-handoff-store";
import { ToolImageSourcePickerModal, type ToolImagePickerTab } from "../tool-image-source-picker";
import { canvasToBlob, loadImageFromFile, triggerBlobDownload } from "../tool-workspace-shell";

type DecomposeChannelKind = "specialist" | "fal" | "canvas-ai" | "local";

type DecomposedLayer = {
    id: string;
    name: string;
    role: "background" | "midground" | "foreground" | "accent";
    canvas: HTMLCanvasElement;
    previewUrl: string;
    visible: boolean;
    hasNativeAlpha: boolean;
    zOffset: number;
    xOffset: number;
    yOffset: number;
    scale: number;
    opacity: number;
};

type SourceImageState = {
    file: File;
    img: HTMLImageElement;
    url: string;
    name: string;
    width: number;
    height: number;
};

const FAL_LAYERED_MODEL_OPTIONS = [
    { value: "fal-ai/qwen-image-layered", label: "Fal · Qwen Image Layered（原生 RGBA 多层拆解）" },
    { value: "fal-ai/seedream-v5.5/layer-decomposition", label: "Fal · Seedream 5.5 Layer Decomposition" },
];

const FAL_SESSION_KEY_STORAGE = "yingce.tools.falSessionKey.v1";

function loadImageElement(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("无法加载生成结果图片"));
        img.src = src;
    });
}

function fileToDataUrl(file: File, maxEdge = 1536): Promise<string> {
    return new Promise((resolve, reject) => {
        const objUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            try {
                const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight, 1));
                const w = Math.max(2, Math.round(img.naturalWidth * scale));
                const h = Math.max(2, Math.round(img.naturalHeight * scale));
                const canvas = document.createElement("canvas");
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext("2d");
                if (!ctx) throw new Error("无法读取图片像素");
                ctx.drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL("image/png"));
            } catch (err) {
                reject(err);
            } finally {
                URL.revokeObjectURL(objUrl);
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(objUrl);
            reject(new Error("读取图片失败"));
        };
        img.src = objUrl;
    });
}

/**
 * 加载返回图层并检测真实 Alpha 通道：
 * - 专用拆层接口（WaveSpeed / Fal Qwen Layered）或支持透明通道的模型直接原样保留真实 RGBA Alpha；
 * - 仅当模型未返回透明像素（opaque）且该层为前景层并允许降级去背时，才执行四角连通边缘羽化去背。
 */
async function decodeLayerUrlToCanvas(url: string, targetW: number, targetH: number, fallbackStripBackdrop: boolean): Promise<{ canvas: HTMLCanvasElement; hasNativeAlpha: boolean; opaque: boolean }> {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) throw new Error(`读取图层失败（HTTP ${res.status}）`);
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
        const img = await loadImageElement(objUrl);
        const w = targetW > 0 ? targetW : img.naturalWidth;
        const h = targetH > 0 ? targetH : img.naturalHeight;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return { canvas, hasNativeAlpha: false, opaque: true };
        ctx.drawImage(img, 0, 0, w, h);

        const imgData = ctx.getImageData(0, 0, w, h);
        const info = inspectLayerAlpha(w, h, imgData.data);
        const usableAlpha = hasUsableLayerTransparency(info);

        if (usableAlpha || !fallbackStripBackdrop) {
            return { canvas, hasNativeAlpha: usableAlpha, opaque: info.opaque === true };
        }

        // 仅在通用生图模型忽略 transparentBackground 返回实色底时作为兜底去背
        const d = imgData.data;
        const bgR = d[0] ?? 255;
        const bgG = d[1] ?? 255;
        const bgB = d[2] ?? 255;
        const visited = new Uint8Array(w * h);
        const queue = new Int32Array(w * h);
        let head = 0;
        let tail = 0;
        const isBgPixel = (idx: number) => Math.abs((d[idx] ?? 0) - bgR) + Math.abs((d[idx + 1] ?? 0) - bgG) + Math.abs((d[idx + 2] ?? 0) - bgB) < 48;
        const push = (x: number, y: number) => {
            if (x < 0 || y < 0 || x >= w || y >= h) return;
            const pos = y * w + x;
            if (visited[pos] || !isBgPixel(pos * 4)) return;
            visited[pos] = 1;
            queue[tail++] = pos;
        };
        for (let x = 0; x < w; x++) {
            push(x, 0);
            push(x, h - 1);
        }
        for (let y = 0; y < h; y++) {
            push(0, y);
            push(w - 1, y);
        }
        while (head < tail) {
            const pos = queue[head++]!;
            const x = pos % w;
            const y = (pos - x) / w;
            d[pos * 4 + 3] = 0;
            push(x + 1, y);
            push(x - 1, y);
            push(x, y + 1);
            push(x, y - 1);
        }
        for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
                const pos = y * w + x;
                if (visited[pos]) continue;
                if (visited[pos - 1] || visited[pos + 1] || visited[pos - w] || visited[pos + w]) {
                    const idx = pos * 4;
                    const dist = Math.abs((d[idx] ?? 0) - bgR) + Math.abs((d[idx + 1] ?? 0) - bgG) + Math.abs((d[idx + 2] ?? 0) - bgB);
                    if (dist < 105) {
                        d[idx + 3] = Math.round(((dist - 36) / 69) * 255);
                    }
                }
            }
        }
        ctx.putImageData(imgData, 0, 0);
        return { canvas, hasNativeAlpha: false, opaque: false };
    } finally {
        URL.revokeObjectURL(objUrl);
    }
}

function sliceImageIntoLocalDepthLayers(img: HTMLImageElement, count: number): DecomposedLayer[] {
    const scale = Math.min(1, 960 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(2, Math.round(img.naturalWidth * scale));
    const h = Math.max(2, Math.round(img.naturalHeight * scale));
    const src = document.createElement("canvas");
    src.width = w;
    src.height = h;
    const sctx = src.getContext("2d", { willReadFrequently: true });
    if (!sctx) return [];
    sctx.drawImage(img, 0, 0, w, h);
    const data = sctx.getImageData(0, 0, w, h).data;

    const layerNames = count === 2 ? ["背景层", "前景主体层"] : count === 3 ? ["背景层", "中景层", "前景主体层"] : ["远景背景层", "中景环境层", "核心主体层", "前景装饰层"];
    const roles: DecomposedLayer["role"][] = count === 2 ? ["background", "foreground"] : count === 3 ? ["background", "midground", "foreground"] : ["background", "midground", "foreground", "accent"];

    const layers: DecomposedLayer[] = [];
    for (let l = 0; l < count; l++) {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) continue;
        const out = ctx.createImageData(w, h);
        const od = out.data;
        const lo = l / count;
        const hi = (l + 1) / count;
        const feather = 0.09;

        for (let i = 0; i < data.length; i += 4) {
            const luma = (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!) / 255;
            let alphaFactor = 0;
            if (l === 0) {
                alphaFactor = 1;
            } else if (luma >= lo - feather && luma <= hi + feather) {
                const edgeLo = Math.min(1, Math.max(0, (luma - (lo - feather)) / Math.max(0.01, feather)));
                const edgeHi = l === count - 1 ? 1 : Math.min(1, Math.max(0, (hi + feather - luma) / Math.max(0.01, feather)));
                alphaFactor = Math.min(edgeLo, edgeHi);
            }
            od[i] = data[i]!;
            od[i + 1] = data[i + 1]!;
            od[i + 2] = data[i + 2]!;
            od[i + 3] = Math.round(data[i + 3]! * alphaFactor);
        }
        ctx.putImageData(out, 0, 0);
        layers.push({
            id: `layer-${l}-${Date.now()}`,
            name: layerNames[l] || `图层 ${l + 1}`,
            role: roles[l] || "midground",
            canvas: c,
            previewUrl: c.toDataURL("image/png"),
            visible: true,
            hasNativeAlpha: l > 0,
            zOffset: l,
            xOffset: 0,
            yOffset: 0,
            scale: 1,
            opacity: 1,
        });
    }
    return layers;
}

export default function Layer3dDecomposeTool() {
    const navigate = useNavigate();
    const { message } = App.useApp();
    const effectiveConfig = useEffectiveConfig();

    const imageModels = useMemo(() => selectableModelsByCapability(effectiveConfig, "image"), [effectiveConfig]);
    const textModels = useMemo(() => selectableModelsByCapability(effectiveConfig, "text"), [effectiveConfig]);
    const specialistModels = useMemo(() => imageModels.filter((model) => supportsLayerDecomposition(effectiveConfig, model)), [effectiveConfig, imageModels]);
    const visionPlannerModel = useMemo(() => {
        const preferred = effectiveConfig.textModel;
        if (preferred && !imageLayerPlannerError(effectiveConfig, preferred)) return preferred;
        return textModels.find((model) => !imageLayerPlannerError(effectiveConfig, model)) || "";
    }, [effectiveConfig, textModels]);

    const userCustomFalChannel = useMemo(() => {
        const channels = effectiveConfig.channels || [];
        return channels.find((ch) => {
            const base = (ch.baseUrl || "").toLowerCase();
            const name = (ch.name || "").toLowerCase();
            return Boolean(ch.apiKey?.trim()) && (base.includes("fal.run") || base.includes("fal.ai") || name.includes("fal"));
        });
    }, [effectiveConfig.channels]);

    const [serverCaps, setServerCaps] = useState<LayerDecomposeCapabilities | null>(null);
    const [falModel, setFalModel] = useState<string>(FAL_LAYERED_MODEL_OPTIONS[0]!.value);
    const [sessionFalKey, setSessionFalKey] = useState<string>(() => {
        try {
            return window.sessionStorage.getItem(FAL_SESSION_KEY_STORAGE) || "";
        } catch {
            return "";
        }
    });
    const [specialistModel, setSpecialistModel] = useState<string>("");
    const [canvasAiModel, setCanvasAiModel] = useState<string>(() => readPreferredToolModel("image"));
    const [editModel, setEditModel] = useState<string>(() => readPreferredToolModel("image"));
    const [channelKind, setChannelKind] = useState<DecomposeChannelKind>(() => (specialistModels.length > 0 ? "specialist" : "fal"));
    const [layerCount, setLayerCount] = useState<number>(4);
    const [customPrompt, setCustomPrompt] = useState("");
    const [source, setSource] = useState<SourceImageState | null>(null);
    const [pickerTab, setPickerTab] = useState<ToolImagePickerTab | null>(null);
    const [dragOver, setDragOver] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [decomposing, setDecomposing] = useState(false);
    const [progressText, setProgressText] = useState("");
    const [layers, setLayers] = useState<DecomposedLayer[]>([]);
    const [selectedLayerId, setSelectedLayerId] = useState<string>("");
    const [globalSpacing, setGlobalSpacing] = useState<number>(0.5);
    const [layerEditPrompt, setLayerEditPrompt] = useState("");
    const [layerBusyAction, setLayerBusyAction] = useState<"edit" | "upscale" | null>(null);
    const [exportingAction, setExportingAction] = useState<"psd" | "asset" | "canvas" | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    const mountRef = useRef<HTMLDivElement>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const meshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
    const highlightRef = useRef<THREE.LineSegments | null>(null);

    useEffect(() => {
        let active = true;
        void getLayerDecomposeCapabilities()
            .then((caps) => {
                if (active) setServerCaps(caps);
            })
            .catch(() => {
                // ignore offline capability probe errors
            });
        return () => {
            active = false;
        };
    }, []);

    useEffect(() => {
        if (specialistModels.length > 0) {
            setSpecialistModel((prev) => (prev && specialistModels.includes(prev) ? prev : specialistModels[0]!));
        }
    }, [specialistModels]);

    useEffect(() => {
        if (!imageModels.length) return;
        const remembered = readPreferredToolModel("image");
        const fallback = remembered && imageModels.includes(remembered) ? remembered : imageModels[0] || "";
        setCanvasAiModel((prev) => (prev && imageModels.includes(prev) ? prev : fallback));
        setEditModel((prev) => (prev && imageModels.includes(prev) ? prev : fallback));
    }, [imageModels]);

    useEffect(() => {
        try {
            if (sessionFalKey.trim()) window.sessionStorage.setItem(FAL_SESSION_KEY_STORAGE, sessionFalKey.trim());
            else window.sessionStorage.removeItem(FAL_SESSION_KEY_STORAGE);
        } catch {
            // ignore storage errors
        }
    }, [sessionFalKey]);

    useEffect(() => {
        return () => {
            if (source?.url) URL.revokeObjectURL(source.url);
        };
    }, [source]);

    const falReady = Boolean(serverCaps?.falConfigured || userCustomFalChannel?.apiKey?.trim() || sessionFalKey.trim());

    const handlePickFile = async (file: File) => {
        try {
            const loaded = await loadImageFromFile(file);
            setSource({ file, img: loaded.img, url: loaded.url, name: file.name, width: loaded.width, height: loaded.height });
        } catch (err) {
            message.error(err instanceof Error ? err.message : "图片加载失败");
        }
    };

    const handleBackToCanvas = () => {
        const projects = useCanvasStore.getState().projects;
        const latest = [...projects].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))[0];
        if (latest?.id) navigate(`/canvas/${encodeURIComponent(latest.id)}`);
        else navigate("/canvas");
    };

    const selectedLayer = useMemo(() => layers.find((item) => item.id === selectedLayerId) ?? layers[layers.length - 1] ?? null, [layers, selectedLayerId]);

    useEffect(() => {
        const count = layers.length;
        layers.forEach((layer) => {
            const mesh = meshesRef.current.get(layer.id);
            if (!mesh) return;
            const zPos = (layer.zOffset - (count - 1) / 2) * globalSpacing;
            mesh.position.set(layer.xOffset, layer.yOffset, zPos);
            mesh.scale.set(layer.scale, layer.scale, 1);
            mesh.visible = layer.visible;
            const mat = mesh.material as THREE.MeshBasicMaterial;
            mat.opacity = layer.opacity;
            mat.needsUpdate = true;
            if (layer.id === selectedLayer?.id && highlightRef.current) {
                highlightRef.current.position.set(layer.xOffset, layer.yOffset, zPos + 0.005);
                highlightRef.current.scale.set(layer.scale, layer.scale, 1);
                highlightRef.current.visible = layer.visible;
            }
        });
    }, [globalSpacing, layers, selectedLayer?.id]);

    const textureSignature = useMemo(() => layers.map((l) => `${l.id}:${l.previewUrl.length}`).join("|"), [layers]);

    useEffect(() => {
        if (!layers.length || !source || !mountRef.current) return;
        const container = mountRef.current;
        const w = Math.max(420, container.clientWidth || 840);
        const h = Math.max(420, container.clientHeight || 580);

        const scene = new THREE.Scene();
        const isDark = document.documentElement.classList.contains("dark");
        scene.background = new THREE.Color(isDark ? "#111215" : "#f3f4f6");

        const grid = new THREE.GridHelper(10, 20, isDark ? 0x2a2d36 : 0xd4d4d8, isDark ? 0x1c1e24 : 0xe5e7eb);
        grid.position.y = -1.35;
        scene.add(grid);

        const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
        camera.position.set(1.7, 0.65, 3.9);
        cameraRef.current = camera;

        const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
        renderer.setSize(w, h);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        container.innerHTML = "";
        container.appendChild(renderer.domElement);
        rendererRef.current = renderer;

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controlsRef.current = controls;

        const aspect = source.width / Math.max(1, source.height);
        const planeH = 2.25;
        const planeW = planeH * aspect;

        const meshMap = new Map<string, THREE.Mesh>();
        const textures: THREE.Texture[] = [];

        layers.forEach((layer, idx) => {
            const tex = new THREE.CanvasTexture(layer.canvas);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.needsUpdate = true;
            textures.push(tex);
            const mat = new THREE.MeshBasicMaterial({
                map: tex,
                transparent: true,
                opacity: layer.opacity,
                side: THREE.DoubleSide,
                depthWrite: idx === 0,
            });
            const mesh = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), mat);
            mesh.position.set(layer.xOffset, layer.yOffset, (layer.zOffset - (layers.length - 1) / 2) * globalSpacing);
            mesh.scale.set(layer.scale, layer.scale, 1);
            mesh.visible = layer.visible;
            scene.add(mesh);
            meshMap.set(layer.id, mesh);
        });
        meshesRef.current = meshMap;

        const borderGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(planeW, planeH));
        const borderMat = new THREE.LineBasicMaterial({ color: 0xfa7014, transparent: true, opacity: 0.85 });
        const highlight = new THREE.LineSegments(borderGeo, borderMat);
        const active = layers.find((l) => l.id === selectedLayerId) ?? layers[layers.length - 1];
        if (active) {
            highlight.position.set(active.xOffset, active.yOffset, (active.zOffset - (layers.length - 1) / 2) * globalSpacing + 0.005);
            highlight.scale.set(active.scale, active.scale, 1);
            highlight.visible = active.visible;
        }
        scene.add(highlight);
        highlightRef.current = highlight;

        let raf = 0;
        const animate = () => {
            raf = requestAnimationFrame(animate);
            controls.update();
            renderer.render(scene, camera);
        };
        raf = requestAnimationFrame(animate);

        const handleResize = () => {
            if (!mountRef.current) return;
            const nw = Math.max(360, mountRef.current.clientWidth);
            const nh = Math.max(360, mountRef.current.clientHeight);
            camera.aspect = nw / nh;
            camera.updateProjectionMatrix();
            renderer.setSize(nw, nh);
        };
        window.addEventListener("resize", handleResize);

        return () => {
            window.removeEventListener("resize", handleResize);
            cancelAnimationFrame(raf);
            controls.dispose();
            textures.forEach((t) => t.dispose());
            meshMap.forEach((m) => {
                m.geometry.dispose();
                (m.material as THREE.Material).dispose();
            });
            borderGeo.dispose();
            borderMat.dispose();
            renderer.dispose();
            rendererRef.current = null;
            cameraRef.current = null;
            controlsRef.current = null;
            meshesRef.current = new Map();
            highlightRef.current = null;
        };
    }, [source, textureSignature]);

    const setCameraPreset = (preset: "front" | "iso" | "top") => {
        if (!cameraRef.current || !controlsRef.current) return;
        if (preset === "front") cameraRef.current.position.set(0, 0, 4.1);
        else if (preset === "top") cameraRef.current.position.set(0, 3.8, 1.4);
        else cameraRef.current.position.set(1.7, 0.65, 3.9);
        controlsRef.current.target.set(0, 0, 0);
        controlsRef.current.update();
    };

    const runDecompose = async () => {
        if (!source) return;

        // 1. 本地快速分层
        if (channelKind === "local") {
            const localLayers = sliceImageIntoLocalDepthLayers(source.img, layerCount);
            setLayers(localLayers);
            setSelectedLayerId(localLayers[localLayers.length - 1]?.id || "");
            message.success(`本地深度分层完成（共 ${localLayers.length} 层）`);
            return;
        }

        const controller = new AbortController();
        abortRef.current = controller;
        setDecomposing(true);

        try {
            // 2. Fal 原生 RGBA 拆层（fal-ai/qwen-image-layered / seedream-v5.5/layer-decomposition）
            if (channelKind === "fal") {
                if (!falReady) {
                    throw new Error("未检测到 Fal API Key：请在「设置 → 模型渠道」添加 Fal 渠道，或在下方输入临时 Fal Key");
                }
                setProgressText(`正在调用 ${falModel} 进行原生 RGBA 拆层（约 25–50 秒）...`);
                const imageDataUrl = await fileToDataUrl(source.file, 1536);
                const falResult = await decomposeImageLayersFal(
                    {
                        imageDataUrl,
                        model: falModel,
                        prompt: customPrompt.trim() || undefined,
                        numLayers: layerCount,
                        falApiKey: sessionFalKey.trim() || userCustomFalChannel?.apiKey?.trim() || undefined,
                        falBaseUrl: userCustomFalChannel?.baseUrl?.includes("fal.run") ? userCustomFalChannel.baseUrl : undefined,
                    },
                    { signal: controller.signal },
                );
                if (!falResult.layers.length) {
                    throw new Error("Fal 拆层未返回任何图层");
                }
                setProgressText(`正在加载 ${falResult.layers.length} 个原生 RGBA 图层到 3D 空间...`);
                const decoded = await Promise.all(
                    falResult.layers.map(async (item, idx) => {
                        const res = await decodeLayerUrlToCanvas(item.dataUrl, item.width || source.width, item.height || source.height, false);
                        return {
                            id: `fal-layer-${idx}-${Date.now()}`,
                            name: item.name || (idx === 0 ? "背景层" : `图层 ${idx + 1}`),
                            role: (idx === 0 ? "background" : idx === falResult.layers.length - 1 ? "foreground" : "midground") as DecomposedLayer["role"],
                            canvas: res.canvas,
                            previewUrl: res.canvas.toDataURL("image/png"),
                            visible: true,
                            hasNativeAlpha: res.hasNativeAlpha,
                            opaque: res.opaque,
                            zOffset: idx,
                            xOffset: 0,
                            yOffset: 0,
                            scale: 1,
                            opacity: 1,
                        };
                    }),
                );
                // 若恰好有一层不透明底图，自动置底 Z=0
                const opaqueIndices = decoded.flatMap((item, i) => (item.opaque ? [i] : []));
                const ordered = opaqueIndices.length === 1 ? [decoded[opaqueIndices[0]!]!, ...decoded.filter((_, i) => i !== opaqueIndices[0]!)] : decoded;
                const finalized: DecomposedLayer[] = ordered.map(({ opaque: _opaque, ...layer }, idx) => ({
                    ...layer,
                    role: idx === 0 ? "background" : idx === ordered.length - 1 ? "foreground" : "midground",
                    zOffset: idx,
                }));
                setLayers(finalized);
                setSelectedLayerId(finalized[finalized.length - 1]?.id || "");
                message.success(`Fal 原生 RGBA 拆层完成（共 ${finalized.length} 层）`);
                return;
            }

            // 3. 影策专用拆层渠道（image-tools-layer-decomposition：WaveSpeed Seedream 5.5 原生拆层，单次返回全部 RGBA PNG）
            if (channelKind === "specialist") {
                if (!specialistModel) {
                    throw new Error("尚未配置专用拆层协议（image-tools-layer-decomposition）渠道，请先在插件/渠道中心配置，或切换为 Fal 原生拆层");
                }
                setProgressText("正在上传原图并调用专用拆层协议...");
                const uploaded = await uploadImage(source.file, undefined, { width: source.width, height: source.height });
                const refImage: ReferenceImage = {
                    id: uploaded.storageKey,
                    name: source.name,
                    type: uploaded.mimeType || "image/png",
                    dataUrl: uploaded.url,
                    storageKey: uploaded.storageKey,
                    width: uploaded.width,
                    height: uploaded.height,
                };
                const specConfig = layerDecompositionConfig(effectiveConfig, specialistModel, { size: `${source.width}x${source.height}` });
                const promptText = `将参考图拆分为${layerCount}张像素对齐的独立透明 PNG 图层，背景置底，保持 ${source.width}×${source.height} 原始画布和对象位置。${customPrompt.trim()}`;
                const taskResult = await runBackendGenerationTask({
                    mode: "image",
                    prompt: promptText,
                    config: specConfig,
                    referenceImages: [refImage],
                    signal: controller.signal,
                    metadata: { source: "tools-hub", toolId: "image-extract", edit: "layer-decomposition", layerDecomposition: true, layerCount },
                    onTaskUpdate: (task) => {
                        if (task.status === "queued") setProgressText("专用拆层任务排队中…");
                        else if (task.status === "running") setProgressText("专用拆层模型正在生成原生 RGBA 图层…");
                    },
                });
                const images = taskResult.images || [];
                if (images.length < 2) {
                    throw new Error(`专用拆层渠道仅返回 ${images.length} 张图，至少需要 2 张独立图层`);
                }
                setProgressText(`正在校验 ${images.length} 张原生透明图层...`);
                const decoded = await Promise.all(
                    images.map(async (imgItem, idx) => {
                        const res = await decodeLayerUrlToCanvas(imgItem.dataUrl, imgItem.width || source.width, imgItem.height || source.height, false);
                        return {
                            id: `spec-layer-${idx}-${Date.now()}`,
                            name: idx === 0 ? "背景底图" : idx === images.length - 1 ? "前景主体层" : `独立图层 ${idx + 1}`,
                            role: (idx === 0 ? "background" : idx === images.length - 1 ? "foreground" : "midground") as DecomposedLayer["role"],
                            canvas: res.canvas,
                            previewUrl: res.canvas.toDataURL("image/png"),
                            visible: true,
                            hasNativeAlpha: res.hasNativeAlpha,
                            opaque: res.opaque,
                            zOffset: idx,
                            xOffset: 0,
                            yOffset: 0,
                            scale: 1,
                            opacity: 1,
                        };
                    }),
                );
                const opaqueIndices = decoded.flatMap((item, i) => (item.opaque ? [i] : []));
                const ordered = opaqueIndices.length === 1 ? [decoded[opaqueIndices[0]!]!, ...decoded.filter((_, i) => i !== opaqueIndices[0]!)] : decoded;
                const finalized: DecomposedLayer[] = ordered.map(({ opaque: _opaque, ...layer }, idx) => ({
                    ...layer,
                    role: idx === 0 ? "background" : idx === ordered.length - 1 ? "foreground" : "midground",
                    zOffset: idx,
                }));
                setLayers(finalized);
                setSelectedLayerId(finalized[finalized.length - 1]?.id || "");
                message.success(`专用拆层完成（共 ${finalized.length} 层原生 RGBA）`);
                return;
            }

            // 4. 画布视觉规划 + 原生透明背景协议拆层（复用画布 canvas-image-layer-plan + transparentBackground）
            if (!canvasAiModel) {
                throw new Error("请先在顶栏或卡片中选择可用的画布图像模型");
            }
            setProgressText("正在上传原图至工作区...");
            const uploaded = await uploadImage(source.file, undefined, { width: source.width, height: source.height });
            const refImage: ReferenceImage = {
                id: uploaded.storageKey,
                name: source.name,
                type: uploaded.mimeType || "image/png",
                dataUrl: uploaded.url,
                storageKey: uploaded.storageKey,
                width: uploaded.width,
                height: uploaded.height,
            };

            let plannedLayers: Array<{ name: string; prompt: string; background: "opaque" | "transparent"; bbox?: [number, number, number, number] }> = [];
            if (visionPlannerModel) {
                try {
                    setProgressText(`正在通过识图模型（${visionPlannerModel}）规划精确图层结构...`);
                    const planResult = await runBackendGenerationTask({
                        mode: "text",
                        prompt: imageLayerPlanningPrompt(customPrompt.trim() || `请合理拆分为 ${layerCount} 个独立可编辑图层（第 1 层为完整修补后的背景底图，其余为独立透明主体）`, { width: source.width, height: source.height }, "recompose"),
                        config: { ...effectiveConfig, model: visionPlannerModel, textModel: visionPlannerModel, taskWorkflowProvider: "model" },
                        referenceImages: [refImage],
                        signal: controller.signal,
                        metadata: { source: "tools-hub", toolId: "image-extract", edit: "layer-planning" },
                    });
                    const parsed = parseImageLayerPlan(planResult.text || "", { width: source.width, height: source.height });
                    plannedLayers = parsed.layers.map((item) => ({
                        name: item.name,
                        prompt: item.generation.prompt,
                        background: item.generation.background,
                        bbox: item.bbox,
                    }));
                } catch {
                    // 识图规划失败时优雅降级为结构化透明图层规划
                }
            }

            if (plannedLayers.length < 2) {
                const extra = customPrompt.trim() ? `补充要求：${customPrompt.trim()}。` : "";
                plannedLayers = [
                    { name: "背景底图", background: "opaque", prompt: `移除画面中的所有前景主体并自然补全被遮挡的背景环境，保持原始构图、光照和比例。${extra}` },
                    { name: "前景主体层", background: "transparent", prompt: `仅保留画面的核心前景主体，移除其余背景并输出真实透明背景，保持原位置和比例。${extra}` },
                ];
                if (layerCount >= 3) {
                    plannedLayers.splice(1, 0, {
                        name: "中景元素层",
                        background: "transparent",
                        prompt: `仅保留画面中景的陈设、道具或辅助结构（不含远景背景和最前景核心主体），输出真实透明背景，保持原位置和比例。${extra}`,
                    });
                }
                if (layerCount >= 4) {
                    plannedLayers.push({
                        name: "前景装饰层",
                        background: "transparent",
                        prompt: `仅保留最前景的装饰、文字或漂浮氛围元素，输出真实透明背景，保持原位置和比例。${extra}`,
                    });
                }
            }

            const targetScale = Math.min(1, 1024 / Math.max(source.width, source.height));
            const targetW = Math.max(2, Math.round(source.width * targetScale));
            const targetH = Math.max(2, Math.round(source.height * targetScale));
            const baseConfig = layerDecompositionConfig(effectiveConfig, canvasAiModel);
            const nextLayers: DecomposedLayer[] = [];

            for (let i = 0; i < plannedLayers.length; i++) {
                const item = plannedLayers[i]!;
                setProgressText(`正在提取「${item.name}」（${i + 1}/${plannedLayers.length}）...`);
                const layerCfg = imageLayerGenerationConfig(baseConfig, { prompt: item.prompt, background: item.background }, i);
                const taskResult = await runBackendGenerationTask({
                    mode: "image",
                    prompt: experimentalLayerPrompt({ prompt: item.prompt, background: item.background }, item.bbox),
                    config: layerCfg,
                    referenceImages: [refImage],
                    signal: controller.signal,
                    metadata: {
                        source: "tools-hub",
                        toolId: "image-extract",
                        edit: "layer-decomposition",
                        ...imageLayerProviderMetadata(layerCfg, i),
                    },
                    onTaskUpdate: (task) => {
                        if (task.status === "queued") setProgressText(`${item.name}（${i + 1}/${plannedLayers.length}）：任务排队中…`);
                        else if (task.status === "running") setProgressText(`${item.name}（${i + 1}/${plannedLayers.length}）：模型生成中…`);
                    },
                });
                const url = taskResult.images?.[0]?.dataUrl;
                if (!url) throw new Error(`${item.name} 未返回图片结果`);
                const decoded = await decodeLayerUrlToCanvas(url, targetW, targetH, i > 0);
                nextLayers.push({
                    id: `canvas-layer-${i}-${Date.now()}`,
                    name: item.name,
                    role: i === 0 ? "background" : i === plannedLayers.length - 1 ? "foreground" : "midground",
                    canvas: decoded.canvas,
                    previewUrl: decoded.canvas.toDataURL("image/png"),
                    visible: true,
                    hasNativeAlpha: decoded.hasNativeAlpha,
                    zOffset: i,
                    xOffset: 0,
                    yOffset: 0,
                    scale: 1,
                    opacity: 1,
                });
            }

            setLayers(nextLayers);
            setSelectedLayerId(nextLayers[nextLayers.length - 1]?.id || "");
            message.success(`画布模型拆层完成（共 ${nextLayers.length} 层）`);
        } catch (err) {
            if ((err as Error)?.name === "AbortError") {
                message.info("已取消拆解");
            } else {
                message.error(err instanceof Error ? err.message : "拆层失败");
            }
        } finally {
            setDecomposing(false);
            setProgressText("");
            abortRef.current = null;
        }
    };

    const runSingleLayerAiAction = async (kind: "edit" | "upscale") => {
        if (!selectedLayer || !source) return;
        if (!editModel) {
            message.warning("请先在顶栏选择「改图/超分」模型");
            return;
        }
        if (kind === "edit" && !layerEditPrompt.trim()) {
            message.warning("请先输入针对当前图层的修改指令");
            return;
        }
        setLayerBusyAction(kind);
        try {
            const isTransparentLayer = selectedLayer.role !== "background";
            const layerBlob = await canvasToBlob(selectedLayer.canvas, "image/png");
            const uploaded = await uploadImage(layerBlob, undefined, { width: selectedLayer.canvas.width, height: selectedLayer.canvas.height });
            const refImage: ReferenceImage = {
                id: uploaded.storageKey,
                name: `${selectedLayer.name}.png`,
                type: "image/png",
                dataUrl: uploaded.url,
                storageKey: uploaded.storageKey,
                width: uploaded.width,
                height: uploaded.height,
            };

            const instruction =
                kind === "upscale"
                    ? `对这张独立图层进行超分放大并增强纹理锐度，严格保持原始构图、位置和配色。${isTransparentLayer ? "保持空白区域为真实透明通道（alpha=0），不要添加新背景。" : ""}`
                    : `仅按以下指令修改该独立图层：${layerEditPrompt.trim()}。严格保持原始画布位置与比例。${isTransparentLayer ? "保持空白区域为真实透明通道（alpha=0），不要添加背景。" : ""}`;

            const runCfg = {
                ...effectiveConfig,
                model: editModel,
                imageModel: editModel,
                count: "1",
                transparentBackground: isTransparentLayer ? "true" : "false",
                ...(kind === "upscale" ? { imageResolution: "2K" } : {}),
            };
            const taskResult = await runBackendGenerationTask({
                mode: "image",
                prompt: instruction,
                config: runCfg,
                referenceImages: [refImage],
                metadata: {
                    source: "tools-hub",
                    toolId: "image-extract",
                    ...imageLayerProviderMetadata(runCfg, isTransparentLayer ? 1 : 0),
                },
            });
            const url = taskResult.images?.[0]?.dataUrl;
            if (!url) throw new Error("未返回生成结果");
            const targetW = kind === "upscale" ? Math.min(2048, selectedLayer.canvas.width * 2) : selectedLayer.canvas.width;
            const targetH = kind === "upscale" ? Math.min(2048, selectedLayer.canvas.height * 2) : selectedLayer.canvas.height;
            const decoded = await decodeLayerUrlToCanvas(url, targetW, targetH, isTransparentLayer);
            const updatedUrl = decoded.canvas.toDataURL("image/png");

            setLayers((prev) => prev.map((item) => (item.id === selectedLayer.id ? { ...item, canvas: decoded.canvas, previewUrl: updatedUrl, hasNativeAlpha: decoded.hasNativeAlpha } : item)));
            if (kind === "edit") setLayerEditPrompt("");
            message.success(kind === "upscale" ? `「${selectedLayer.name}」AI 超分完成` : `「${selectedLayer.name}」指令改图完成`);
        } catch (err) {
            message.error(err instanceof Error ? err.message : "单层 AI 处理失败");
        } finally {
            setLayerBusyAction(null);
        }
    };

    const updateLayer = (id: string, patch: Partial<DecomposedLayer>) => {
        setLayers((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    };

    const handleExportPsd = () => {
        if (!layers.length || !source) return;
        setExportingAction("psd");
        try {
            const w = layers[0]!.canvas.width;
            const h = layers[0]!.canvas.height;
            const psdChildren: Layer[] = layers.map((layer) => ({
                name: layer.name,
                hidden: !layer.visible,
                opacity: layer.opacity,
                canvas: layer.canvas,
            }));
            const psdDoc: Psd = { width: w, height: h, children: psdChildren };
            const buffer = writePsd(psdDoc);
            const blob = new Blob([buffer], { type: "application/octet-stream" });
            triggerBlobDownload(blob, `${source.name.replace(/\.[^/.]+$/, "")}-3d-layers.psd`);
            message.success("已导出分层 PSD 文件");
        } catch (err) {
            message.error(err instanceof Error ? err.message : "导出 PSD 失败");
        } finally {
            setExportingAction(null);
        }
    };

    const handleSnapshotExport = useCallback(
        async (modeKind: "asset" | "canvas") => {
            if (!rendererRef.current || !source) return;
            setExportingAction(modeKind);
            try {
                const blob = await canvasToBlob(rendererRef.current.domElement, "image/png");
                const result = await saveToolOutputToWorkspace({
                    blob,
                    filename: `${source.name.replace(/\.[^/.]+$/, "")}-3d-view.png`,
                    kind: "image",
                    toolTitle: "3D 图层拆解",
                    sendToCanvas: modeKind === "canvas",
                    width: rendererRef.current.domElement.width,
                    height: rendererRef.current.domElement.height,
                });
                if (modeKind === "asset") {
                    message.success("已将 3D 视角抓拍保存到资产库");
                } else {
                    message.success("已回传到自由画布");
                    if (result.canvasId) navigate(`/canvas/${encodeURIComponent(result.canvasId)}`);
                }
            } catch (err) {
                message.error(err instanceof Error ? err.message : "导出失败");
            } finally {
                setExportingAction(null);
            }
        },
        [message, navigate, source],
    );

    const handleExportSingleLayerPng = async () => {
        if (!selectedLayer || !source) return;
        const blob = await canvasToBlob(selectedLayer.canvas, "image/png");
        triggerBlobDownload(blob, `${source.name.replace(/\.[^/.]+$/, "")}-${selectedLayer.name}.png`);
        message.success(`已导出「${selectedLayer.name}」透明 PNG`);
    };

    const activeChannelSummary = useMemo(() => {
        if (channelKind === "fal") {
            return falModel === "fal-ai/qwen-image-layered" ? "Fal · Qwen Image Layered" : "Fal · Seedream 5.5 拆层";
        }
        if (channelKind === "specialist") return specialistModel || "专用拆层协议（未配置）";
        if (channelKind === "canvas-ai") return canvasAiModel || "画布图像模型";
        return "本地快速分层";
    }, [canvasAiModel, channelKind, falModel, specialistModel]);

    const noteCopy = useMemo(() => {
        if (channelKind === "fal") {
            return {
                title: "Fal 原生 RGBA 拆层",
                body: falReady
                    ? `通过影策后端直连 Fal Queue（${falModel}），单次推理输出像素级对齐的原生透明 RGBA PNG 图层（非白底抠图）；拆解后支持 Three.js 3D 纵深排版、单层指令改图、单层 AI 放大与导出分层 PSD。`
                    : "需配置 Fal API Key（支持自动复用「设置 → 模型渠道」中的 Fal 渠道，或在上方输入本次会话密钥），调用 fal-ai/qwen-image-layered 原生输出像素对齐透明 RGBA 多层。",
            };
        }
        if (channelKind === "specialist") {
            return {
                title: "专用拆层协议（Seedream 5.5 / WaveSpeed）",
                body:
                    specialistModels.length > 0
                        ? "调用影策已接入的 image-tools-layer-decomposition 专用拆层协议（如 bytedance/seedream-v5.5/layer-decomposition），单次请求直接输出多张像素对齐的原生透明 PNG 图层。"
                        : "当前账号尚未启用 image-tools-layer-decomposition 渠道模型；你可以去「插件 / 渠道设置」接入 WaveSpeed Seedream 5.5 拆层，或直接切换到「Fal 原生拆层」。",
            };
        }
        if (channelKind === "canvas-ai") {
            return {
                title: "画布模型视觉规划拆层",
                body: visionPlannerModel
                    ? `复用影策画布原生拆层管线：先由识图模型（${visionPlannerModel}）规划精确图层结构，再以原生 transparentBackground 透明背景协议提取各层并自动校验真实 Alpha 通道。`
                    : "以原生 transparentBackground 透明背景协议调用所选画布图像模型提取独立图层；推荐优先使用「Fal 原生拆层」或「专用拆层协议」获得最高像素对齐精度。",
            };
        }
        return {
            title: "本地快速深度分层",
            body: "在浏览器本地即时按画面层次拆出透明切片并排布到 3D 空间（零积分消耗），适合离线快速预演；拆解后仍支持单层调用画布模型指令改图或超分。",
        };
    }, [channelKind, falModel, falReady, specialistModels.length, visionPlannerModel]);

    return (
        <main className="atelier-tool-page">
            {/* Top Workspace Bar */}
            <header className="atelier-tool-topbar">
                <div className="atelier-tool-topbar-left">
                    <button type="button" className="atelier-tool-pill-btn" onClick={handleBackToCanvas}>
                        <LayoutGrid className="size-3.5" aria-hidden="true" />
                        <span>画布</span>
                    </button>
                    <span className="atelier-tool-active-tab">
                        <Layers className="size-3.5" aria-hidden="true" />
                        <span>3D 图层拆解</span>
                    </span>
                    <button type="button" className="atelier-tool-pill-btn" onClick={() => navigate("/tools")}>
                        <ArrowLeft className="size-3.5" aria-hidden="true" />
                        <span>工具列表</span>
                    </button>
                </div>

                <div className="atelier-tool-topbar-right">
                    <div className="atelier-tool-model-slot">
                        <span className="atelier-tool-model-label">拆层</span>
                        <span className="atelier-tool-channel-badge" title={activeChannelSummary}>
                            {activeChannelSummary}
                        </span>
                    </div>
                    <div className="atelier-tool-model-slot">
                        <span className="atelier-tool-model-label">改图/超分</span>
                        <ModelPicker
                            config={effectiveConfig}
                            capability="image"
                            value={editModel}
                            onChange={(next) => {
                                setEditModel(next);
                                writePreferredToolModel("image", next);
                            }}
                        />
                    </div>
                    {layers.length > 0 ? (
                        <div className="atelier-tool-export-group">
                            <Button
                                size="small"
                                icon={<RefreshCw className="size-3.5" />}
                                onClick={() => {
                                    setLayers([]);
                                    setSelectedLayerId("");
                                }}
                            >
                                重新选图
                            </Button>
                            <Button size="small" icon={<Download className="size-3.5" />} loading={exportingAction === "psd"} onClick={handleExportPsd}>
                                导出 PSD
                            </Button>
                            <Button size="small" icon={<FolderPlus className="size-3.5" />} loading={exportingAction === "asset"} onClick={() => void handleSnapshotExport("asset")}>
                                保存资产
                            </Button>
                            <Button size="small" type="primary" icon={<Camera className="size-3.5" />} loading={exportingAction === "canvas"} onClick={() => void handleSnapshotExport("canvas")}>
                                回传画布
                            </Button>
                        </div>
                    ) : null}
                </div>
            </header>

            {/* Dotted Spatial Stage */}
            {layers.length === 0 ? (
                <div className="atelier-dot-canvas">
                    <section className="atelier-launch-card" aria-label="3D 图层拆解配置">
                        <div className="atelier-launch-head">
                            <h1>3D 图层拆解</h1>
                            <p>先上传或选择图片预览，自由切换 Fal（Qwen Layered / Seedream 5.5）或专用拆层渠道与参数，确认后再点击开始拆解。</p>
                        </div>

                        {/* 3-Source Image Dropzone / Preview */}
                        <div
                            className={cn("atelier-launch-dropzone", dragOver && "is-dragover", source && "has-preview")}
                            onDragOver={(event) => {
                                event.preventDefault();
                                setDragOver(true);
                            }}
                            onDragLeave={() => setDragOver(false)}
                            onDrop={(event) => {
                                event.preventDefault();
                                setDragOver(false);
                                const file = event.dataTransfer.files?.[0];
                                if (file) void handlePickFile(file);
                            }}
                        >
                            {source ? (
                                <div className="atelier-launch-preview">
                                    <img src={source.url} alt={source.name} />
                                    <div className="atelier-launch-preview-bar">
                                        <span className="truncate">
                                            {source.name} · {source.width}×{source.height}
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                            <button type="button" className="tool-ws-source-btn" onClick={() => setPickerTab("canvas")}>
                                                从画布换图
                                            </button>
                                            <button type="button" className="tool-ws-source-btn" onClick={() => fileInputRef.current?.click()}>
                                                本地换图
                                            </button>
                                            <button type="button" className="tool-ws-source-btn" onClick={() => setSource(null)}>
                                                清除
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <>
                                    <div className="atelier-launch-dropzone-hint">拖拽图片到此处，或通过下方任意方式选图（选图后不会自动发送）</div>
                                    <div className="tool-ws-source-actions">
                                        <button type="button" className="tool-ws-source-btn" onClick={() => setPickerTab("canvas")}>
                                            <ImageIcon className="size-3.5" aria-hidden="true" />
                                            <span>从画布选图</span>
                                        </button>
                                        <button type="button" className="tool-ws-source-btn" onClick={() => setPickerTab("history")}>
                                            <Clock3 className="size-3.5" aria-hidden="true" />
                                            <span>从历史选图</span>
                                        </button>
                                        <button type="button" className="tool-ws-source-btn" onClick={() => fileInputRef.current?.click()}>
                                            <Upload className="size-3.5" aria-hidden="true" />
                                            <span>上传本地图片</span>
                                        </button>
                                    </div>
                                </>
                            )}
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/*"
                                hidden
                                onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    if (file) void handlePickFile(file);
                                    event.target.value = "";
                                }}
                            />
                        </div>

                        {/* Specialist Decompose Channel Selector */}
                        <div className="atelier-launch-field">
                            <div className="atelier-launch-field-head">
                                <span>拆层渠道与模型</span>
                                <div className="atelier-mode-switch" role="tablist" aria-label="拆层渠道类型">
                                    <button type="button" role="tab" aria-selected={channelKind === "fal"} className={cn("atelier-mode-tab", channelKind === "fal" && "is-active")} onClick={() => setChannelKind("fal")}>
                                        Fal 原生拆层
                                    </button>
                                    <button type="button" role="tab" aria-selected={channelKind === "specialist"} className={cn("atelier-mode-tab", channelKind === "specialist" && "is-active")} onClick={() => setChannelKind("specialist")}>
                                        专用协议{specialistModels.length > 0 ? ` (${specialistModels.length})` : ""}
                                    </button>
                                    <button type="button" role="tab" aria-selected={channelKind === "canvas-ai"} className={cn("atelier-mode-tab", channelKind === "canvas-ai" && "is-active")} onClick={() => setChannelKind("canvas-ai")}>
                                        画布模型
                                    </button>
                                    <button type="button" role="tab" aria-selected={channelKind === "local"} className={cn("atelier-mode-tab", channelKind === "local" && "is-active")} onClick={() => setChannelKind("local")}>
                                        本地
                                    </button>
                                </div>
                            </div>

                            <div className="atelier-launch-model-row">
                                {channelKind === "fal" ? (
                                    <Select className="min-w-0 flex-1" value={falModel} options={FAL_LAYERED_MODEL_OPTIONS} onChange={setFalModel} />
                                ) : channelKind === "specialist" ? (
                                    specialistModels.length > 0 ? (
                                        <Select className="min-w-0 flex-1" value={specialistModel} options={specialistModels.map((m) => ({ value: m, label: `${m}（专用透明拆层）` }))} onChange={setSpecialistModel} />
                                    ) : (
                                        <div className="atelier-launch-local-pill justify-between">
                                            <span>尚未配置 Seedream 5.5 专用拆层渠道</span>
                                            <button type="button" className="atelier-mini-link" onClick={() => navigate("/settings?section=channels")}>
                                                <Settings2 className="size-3" />
                                                <span>去配置</span>
                                            </button>
                                        </div>
                                    )
                                ) : channelKind === "canvas-ai" ? (
                                    <div className="min-w-0 flex-1">
                                        <ModelPicker
                                            config={effectiveConfig}
                                            capability="image"
                                            value={canvasAiModel}
                                            onChange={(next) => {
                                                setCanvasAiModel(next);
                                                writePreferredToolModel("image", next);
                                            }}
                                        />
                                    </div>
                                ) : (
                                    <div className="atelier-launch-local-pill">浏览器本地实时分层（免模型、零消耗）</div>
                                )}

                                <div className="atelier-layer-count-pills" role="group" aria-label="拆解层数">
                                    {[3, 4, 6].map((count) => (
                                        <button key={count} type="button" className={cn("atelier-count-pill", layerCount === count && "is-active")} onClick={() => setLayerCount(count)}>
                                            {count} 层
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {channelKind === "fal" && !serverCaps?.falConfigured && !userCustomFalChannel?.apiKey?.trim() ? (
                                <div className="atelier-fal-key-row">
                                    <Input.Password
                                        size="small"
                                        prefix={<KeyRound className="size-3.5 opacity-55" aria-hidden="true" />}
                                        value={sessionFalKey}
                                        onChange={(event) => setSessionFalKey(event.target.value)}
                                        placeholder="输入本次会话 Fal API Key（仅存于当前标签页，或去设置配置系统 Fal 渠道）"
                                    />
                                    <Button size="small" icon={<Settings2 className="size-3.5" />} onClick={() => navigate("/settings?section=channels")}>
                                        渠道设置
                                    </Button>
                                </div>
                            ) : channelKind === "fal" ? (
                                <div className="atelier-fal-ready-hint">已自动检测到可用 Fal 渠道：{serverCaps?.falChannelName || userCustomFalChannel?.name || "Fal 渠道"}（原生 RGBA 透明分层已就绪）</div>
                            ) : null}
                        </div>

                        {/* Optional Custom Prompt */}
                        <div className="atelier-launch-field">
                            <Input value={customPrompt} onChange={(event) => setCustomPrompt(event.target.value)} placeholder="可选：补充希望重点拆出的元素或拆层要求（留空则全自动拆解）" disabled={decomposing} />
                        </div>

                        {/* Info Box */}
                        <div className="atelier-launch-note">
                            <strong>{noteCopy.title}：</strong>
                            {noteCopy.body}
                        </div>

                        {/* Primary Launch CTA */}
                        <div className="atelier-launch-cta-row">
                            <button type="button" className={cn("atelier-launch-cta", (!source || decomposing) && "is-disabled")} disabled={!source || decomposing} onClick={() => void runDecompose()}>
                                {decomposing ? (
                                    <>
                                        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                                        <span>{progressText || "正在拆解图层..."}</span>
                                    </>
                                ) : (
                                    <>
                                        <Sparkles className="size-4" aria-hidden="true" />
                                        <span>{source ? "开始 3D 图层拆解" : "请先上传或选择一张图片"}</span>
                                    </>
                                )}
                            </button>
                            {decomposing ? (
                                <Button danger onClick={() => abortRef.current?.abort()}>
                                    取消
                                </Button>
                            ) : null}
                        </div>
                    </section>
                </div>
            ) : (
                <div className="atelier-3d-workspace">
                    {/* Center Three.js Viewport */}
                    <div className="atelier-3d-viewport-wrap">
                        <div ref={mountRef} className="atelier-3d-canvas-mount" />
                        <div className="atelier-3d-floating-bar">
                            <button type="button" className="tool-ws-source-btn" onClick={() => setCameraPreset("front")}>
                                正面
                            </button>
                            <button type="button" className="tool-ws-source-btn" onClick={() => setCameraPreset("iso")}>
                                3D 透视
                            </button>
                            <button type="button" className="tool-ws-source-btn" onClick={() => setCameraPreset("top")}>
                                俯视
                            </button>
                            <div className="atelier-3d-spacing-control">
                                <span>全局纵深</span>
                                <Slider min={0} max={1.4} step={0.05} value={globalSpacing} onChange={setGlobalSpacing} style={{ width: 110, margin: "0 6px" }} />
                            </div>
                        </div>
                    </div>

                    {/* Right Layer Stack & Single-Layer AI Edit/Upscale Inspector */}
                    <aside className="atelier-3d-inspector">
                        <div className="atelier-inspector-section">
                            <div className="atelier-inspector-head">
                                <span>已拆解图层 ({layers.length})</span>
                                <span className="text-xs opacity-60">点击选中单层</span>
                            </div>
                            <div className="atelier-layer-list">
                                {[...layers].reverse().map((layer) => {
                                    const active = layer.id === selectedLayer?.id;
                                    return (
                                        <div key={layer.id} className={cn("atelier-layer-row", active && "is-active")}>
                                            <button type="button" className="atelier-layer-select" onClick={() => setSelectedLayerId(layer.id)}>
                                                <img src={layer.previewUrl} alt={layer.name} className="atelier-layer-thumb" />
                                                <div className="min-w-0 flex-1 text-left">
                                                    <div className="truncate text-xs font-medium">{layer.name}</div>
                                                    <div className="text-[11px] opacity-60">
                                                        Z: {layer.zOffset.toFixed(1)} · {layer.hasNativeAlpha ? "原生 Alpha" : "不透明底图"}
                                                    </div>
                                                </div>
                                            </button>
                                            <button type="button" className="atelier-layer-eye" aria-label={layer.visible ? `隐藏 ${layer.name}` : `显示 ${layer.name}`} onClick={() => updateLayer(layer.id, { visible: !layer.visible })}>
                                                {layer.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5 opacity-45" />}
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {selectedLayer ? (
                            <>
                                <div className="atelier-inspector-section">
                                    <div className="atelier-inspector-head">
                                        <span>单层空间变换 · {selectedLayer.name}</span>
                                        <button type="button" className="atelier-mini-link" onClick={() => updateLayer(selectedLayer.id, { xOffset: 0, yOffset: 0, scale: 1, opacity: 1 })}>
                                            <RotateCcw className="size-3" />
                                            <span>重置</span>
                                        </button>
                                    </div>
                                    <div className="atelier-transform-grid">
                                        <label>
                                            <span>Z 轴深度 ({selectedLayer.zOffset.toFixed(1)})</span>
                                            <Slider min={-2} max={5} step={0.1} value={selectedLayer.zOffset} onChange={(v) => updateLayer(selectedLayer.id, { zOffset: v })} />
                                        </label>
                                        <label>
                                            <span>水平偏移 X ({selectedLayer.xOffset.toFixed(2)})</span>
                                            <Slider min={-1.5} max={1.5} step={0.02} value={selectedLayer.xOffset} onChange={(v) => updateLayer(selectedLayer.id, { xOffset: v })} />
                                        </label>
                                        <label>
                                            <span>垂直偏移 Y ({selectedLayer.yOffset.toFixed(2)})</span>
                                            <Slider min={-1.5} max={1.5} step={0.02} value={selectedLayer.yOffset} onChange={(v) => updateLayer(selectedLayer.id, { yOffset: v })} />
                                        </label>
                                        <label>
                                            <span>缩放 ({Math.round(selectedLayer.scale * 100)}%)</span>
                                            <Slider min={0.3} max={2} step={0.02} value={selectedLayer.scale} onChange={(v) => updateLayer(selectedLayer.id, { scale: v })} />
                                        </label>
                                        <label>
                                            <span>透明度 ({Math.round(selectedLayer.opacity * 100)}%)</span>
                                            <Slider min={0} max={1} step={0.05} value={selectedLayer.opacity} onChange={(v) => updateLayer(selectedLayer.id, { opacity: v })} />
                                        </label>
                                    </div>
                                </div>

                                <div className="atelier-inspector-section">
                                    <div className="atelier-inspector-head">
                                        <span>单层指令改图 & AI 超分</span>
                                    </div>
                                    <Input.TextArea
                                        rows={2}
                                        value={layerEditPrompt}
                                        onChange={(event) => setLayerEditPrompt(event.target.value)}
                                        placeholder={`对「${selectedLayer.name}」输入改图指令，例如：换成暖金色丝绸材质...`}
                                        disabled={Boolean(layerBusyAction)}
                                    />
                                    <div className="atelier-single-layer-actions">
                                        <Button type="primary" size="small" icon={<Wand2 className="size-3.5" />} loading={layerBusyAction === "edit"} disabled={layerBusyAction === "upscale"} onClick={() => void runSingleLayerAiAction("edit")}>
                                            单层改图
                                        </Button>
                                        <Button size="small" icon={<ZoomIn className="size-3.5" />} loading={layerBusyAction === "upscale"} disabled={layerBusyAction === "edit"} onClick={() => void runSingleLayerAiAction("upscale")}>
                                            AI 超分放大
                                        </Button>
                                        <Button size="small" icon={<Download className="size-3.5" />} onClick={() => void handleExportSingleLayerPng()}>
                                            导出单层 PNG
                                        </Button>
                                    </div>
                                </div>
                            </>
                        ) : null}
                    </aside>
                </div>
            )}

            <ToolImageSourcePickerModal open={pickerTab !== null} initialTab={pickerTab ?? "canvas"} onClose={() => setPickerTab(null)} onSelectFile={(file) => void handlePickFile(file)} />
        </main>
    );
}
