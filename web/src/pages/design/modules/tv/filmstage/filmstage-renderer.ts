import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { canvasBlob } from "../../../shared/media";
import { STAGE_RATIOS, interpolateFilmStageTransform, type FilmStageScene, type StageObject, type StageTransform } from "./filmstage-scene";

type StageEntry = { model: StageObject; pivot: THREE.Object3D; camera?: THREE.PerspectiveCamera; helper?: THREE.CameraHelper };
type View = { camera: boolean; selected: string; tool: "translate" | "rotate"; time: number };
const EDITOR_LAYER = 1;
const FRAME_COLOR = new THREE.Color(0xe6e9ee);

function primitive(parent: THREE.Object3D, geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.75 }));
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
}

function meshFor(object: StageObject): THREE.Group {
    const group = new THREE.Group();
    const tint = object.color;
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, color = tint) => primitive(group, new THREE.BoxGeometry(w, h, d), color, x, y, z);
    const cylinder = (top: number, base: number, height: number, x: number, y: number, z: number, color = tint) => primitive(group, new THREE.CylinderGeometry(top, base, height, 16), color, x, y, z);
    const ball = (r: number, x: number, y: number, z: number, color = tint) => primitive(group, new THREE.SphereGeometry(r, 16, 12), color, x, y, z);
    switch (object.kind) {
        case "actor": {
            const skin = "#c69e7c";
            const trousers = "#263249";
            const torso = ball(0.3, 0, 1.11, 0);
            torso.scale.set(0.85, 1.1, 0.63);
            ball(0.17, 0, 1.57, 0, skin);
            ball(0.168, 0, 1.65, -0.01, trousers).scale.y = 0.66;
            for (const side of [-1, 1]) {
                cylinder(0.052, 0.049, 0.33, side * 0.29, 1.06, 0);
                ball(0.057, side * 0.29, 0.852, 0, skin);
                cylinder(0.09, 0.064, 0.53, side * 0.105, 0.47, 0, trousers);
                box(0.15, 0.13, 0.28, side * 0.105, 0.074, 0.045, trousers);
            }
            break;
        }
        case "cylinder":
            cylinder(0.5, 0.5, 1, 0, 0.5, 0);
            break;
        case "couch":
            box(2.55, 0.38, 0.92, 0, 0.31, 0);
            box(2.55, 0.67, 0.22, 0, 0.67, -0.36);
            box(0.26, 0.32, 0.9, -1.17, 0.58, 0);
            box(0.26, 0.32, 0.9, 1.17, 0.58, 0);
            break;
        case "lamp":
            cylinder(0.24, 0.34, 0.32, 0, 1.64, 0);
            cylinder(0.028, 0.04, 1.55, 0, 0.78, 0, "#495467");
            cylinder(0.25, 0.26, 0.07, 0, 0.04, 0, "#495467");
            break;
        case "tree":
            cylinder(0.1, 0.18, 1.6, 0, 0.8, 0, "#7f6454");
            ball(0.64, 0, 1.95, 0);
            ball(0.47, 0.4, 1.66, 0.07);
            break;
        default:
            box(1, 1, 1, 0, 0.5, 0);
    }
    return group;
}

function release(object: THREE.Object3D) {
    object.traverse((child) => {
        if (!(child instanceof THREE.Mesh || child instanceof THREE.Line)) return;
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) material.dispose();
    });
}

function applyTransform(object: THREE.Object3D, transform: StageTransform, camera: boolean) {
    object.position.fromArray(transform.position);
    object.rotation.set(...(transform.rotation.map(THREE.MathUtils.degToRad) as [number, number, number]), "YXZ");
    if (!camera) object.scale.fromArray(transform.scale);
}

function dimensions(width: number, ratio: number) {
    const height = Math.round(width / ratio / 2) * 2;
    return { width, height };
}

function createRenderer() {
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    return renderer;
}

function createFallback2DFilmStageRenderer(host: HTMLDivElement, onEdit: (id: string, transform: StageTransform) => void) {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", "3D 片场画布视口 (2D 预演)");
    canvas.style.cssText = "width: 100%; height: 100%; display: block;";
    host.append(canvas);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("当前浏览器不支持 Canvas 渲染。");
    const ctx = context;
    let current: FilmStageScene | null = null;
    let view: View = { camera: false, selected: "", tool: "translate", time: 0 };
    let backgroundImage: HTMLImageElement | null = null;
    let unit = 28;
    let drag: { id: string; start: StageTransform; x: number; y: number } | null = null;
    const COS = Math.cos(Math.PI / 6);
    const SIN = Math.sin(Math.PI / 6);

    const transformAt = (model: StageObject, time: number) => interpolateFilmStageTransform(model.keyframes, time, model.transform);
    const project = (x: number, y: number, z: number) => ({ x: canvas.width / 2 + (x - z) * COS * unit, y: canvas.height * 0.58 + (x + z) * SIN * unit - y * unit });

    function drawIcon(model: StageObject, transform: StageTransform, selected: boolean) {
        const [x, y, z] = transform.position;
        const s = Math.max(0.3, (transform.scale[0] + transform.scale[1] + transform.scale[2]) / 3) * unit;
        const base = project(x, y, z);
        ctx.save();
        ctx.translate(base.x, base.y);
        ctx.fillStyle = model.color;
        ctx.strokeStyle = selected ? "#7cc4ff" : "rgba(255,255,255,0.55)";
        ctx.lineWidth = selected ? 2 : 1;
        ctx.beginPath();
        switch (model.kind) {
            case "actor":
                ctx.arc(0, -1.6 * s, 0.22 * s, 0, Math.PI * 2);
                ctx.moveTo(-0.25 * s, -1.3 * s);
                ctx.roundRect(-0.25 * s, -1.3 * s, 0.5 * s, 1.3 * s, 0.15 * s);
                break;
            case "camera": {
                const yaw = transform.rotation[1];
                const dir = project(x - Math.sin(yaw) * 2.5, y, z - Math.cos(yaw) * 2.5);
                const dx = dir.x - base.x;
                const dy = dir.y - base.y;
                ctx.rect(-0.3 * s, -0.5 * s, 0.6 * s, 0.4 * s);
                ctx.fill();
                ctx.stroke();
                ctx.beginPath();
                ctx.fillStyle = "rgba(124,196,255,0.16)";
                ctx.moveTo(0, -0.3 * s);
                ctx.lineTo(dx - dy * 0.4, dy + dx * 0.4 - 0.3 * s);
                ctx.lineTo(dx + dy * 0.4, dy - dx * 0.4 - 0.3 * s);
                ctx.closePath();
                break;
            }
            case "couch":
                ctx.roundRect(-0.9 * s, -0.5 * s, 1.8 * s, 0.5 * s, 0.1 * s);
                ctx.roundRect(-0.9 * s, -0.85 * s, 1.8 * s, 0.35 * s, 0.1 * s);
                break;
            case "lamp":
                ctx.rect(-0.03 * s, -1.6 * s, 0.06 * s, 1.6 * s);
                ctx.moveTo(-0.3 * s, -1.5 * s);
                ctx.lineTo(0.3 * s, -1.5 * s);
                ctx.lineTo(0.18 * s, -1.85 * s);
                ctx.lineTo(-0.18 * s, -1.85 * s);
                ctx.closePath();
                break;
            case "tree":
                ctx.rect(-0.08 * s, -0.6 * s, 0.16 * s, 0.6 * s);
                ctx.moveTo(0, -2.2 * s);
                ctx.lineTo(0.6 * s, -0.6 * s);
                ctx.lineTo(-0.6 * s, -0.6 * s);
                ctx.closePath();
                break;
            case "cylinder":
                ctx.ellipse(0, -1 * s, 0.4 * s, 0.15 * s, 0, 0, Math.PI * 2);
                ctx.rect(-0.4 * s, -1 * s, 0.8 * s, 1 * s);
                break;
            case "wall":
                ctx.rect(-1.2 * s, -1.6 * s, 2.4 * s, 1.6 * s);
                break;
            default:
                ctx.moveTo(0, -1.1 * s);
                ctx.lineTo(0.5 * s, -0.8 * s);
                ctx.lineTo(0.5 * s, -0.1 * s);
                ctx.lineTo(0, 0.2 * s);
                ctx.lineTo(-0.5 * s, -0.1 * s);
                ctx.lineTo(-0.5 * s, -0.8 * s);
                ctx.closePath();
        }
        ctx.fill();
        ctx.stroke();
        if (selected) {
            ctx.beginPath();
            ctx.strokeStyle = "#7cc4ff";
            ctx.lineWidth = 2;
            ctx.ellipse(0, 0, 0.9 * s, 0.45 * s, 0, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.fillStyle = selected ? "#e6f3ff" : "rgba(230,233,238,0.8)";
        ctx.font = "12px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(model.name, 0, 0.45 * s + 12);
        ctx.restore();
    }

    function draw(time = view.time) {
        const { width, height } = canvas;
        ctx.fillStyle = "#0d0e13";
        ctx.fillRect(0, 0, width, height);
        if (backgroundImage?.complete) {
            ctx.globalAlpha = 0.35;
            ctx.drawImage(backgroundImage, 0, 0, width, height);
            ctx.globalAlpha = 1;
        }
        const center = project(0, 0, 0);
        const glow = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, Math.max(width, height) * 0.6);
        glow.addColorStop(0, "rgba(124,150,200,0.22)");
        glow.addColorStop(1, "rgba(13,14,19,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);
        ctx.lineWidth = 1;
        for (let i = -21; i <= 21; i += 1) {
            ctx.strokeStyle = i === 0 ? "rgba(160,180,215,0.45)" : "rgba(120,135,165,0.16)";
            ctx.beginPath();
            let a = project(i, 0, -21);
            let b = project(i, 0, 21);
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            a = project(-21, 0, i);
            b = project(21, 0, i);
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
        }
        if (current) {
            const items = current.objects
                .filter((model) => model.visible)
                .map((model) => ({ model, transform: transformAt(model, time) }))
                .sort((a, b) => a.transform.position[0] + a.transform.position[2] - (b.transform.position[0] + b.transform.position[2]));
            for (const item of items) drawIcon(item.model, item.transform, item.model.id === view.selected);
            const active = current.objects.find((model) => model.id === current?.activeCameraId);
            ctx.font = "600 13px system-ui, sans-serif";
            ctx.textAlign = "left";
            const label = `机位: ${active?.name ?? "未选定"} · 2D 预演`;
            ctx.fillStyle = "rgba(20,24,34,0.85)";
            ctx.fillRect(12, 12, ctx.measureText(label).width + 20, 26);
            ctx.fillStyle = "#e6e9ee";
            ctx.fillText(label, 22, 30);
        }
    }

    function resize() {
        canvas.width = Math.max(1, host.clientWidth);
        canvas.height = Math.max(1, host.clientHeight);
        draw();
    }

    function pick(px: number, py: number) {
        if (!current) return null;
        let best: { id: string; distance: number } | null = null;
        for (const model of current.objects) {
            if (!model.visible) continue;
            const [x, y, z] = transformAt(model, view.time).position;
            const point = project(x, y, z);
            const distance = Math.hypot(point.x - px, point.y - unit * 0.6 - py);
            if (distance < unit * 1.4 && (!best || distance < best.distance)) best = { id: model.id, distance };
        }
        return best?.id ?? null;
    }

    const local = (event: PointerEvent) => {
        const rect = canvas.getBoundingClientRect();
        return { x: ((event.clientX - rect.left) / rect.width) * canvas.width, y: ((event.clientY - rect.top) / rect.height) * canvas.height };
    };
    const onDown = (event: PointerEvent) => {
        if (view.camera || !current) return;
        const point = local(event);
        const id = pick(point.x, point.y);
        const model = id === view.selected ? current.objects.find((item) => item.id === id) : undefined;
        if (!model) return;
        drag = { id: model.id, start: transformAt(model, view.time), ...point };
        canvas.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
        if (!drag) return;
        const point = local(event);
        const u = (point.x - drag.x) / (COS * unit);
        const v = (point.y - drag.y) / (SIN * unit);
        const [x, y, z] = drag.start.position;
        onEdit(drag.id, { ...drag.start, position: [x + (u + v) / 2, y, z + (v - u) / 2] });
    };
    const onUp = (event: PointerEvent) => {
        if (!drag) return;
        drag = null;
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    const onWheel = (event: WheelEvent) => {
        event.preventDefault();
        unit = Math.min(120, Math.max(8, unit * (event.deltaY > 0 ? 0.9 : 1.1)));
        draw();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    async function record(onTime: (time: number) => void, signal: AbortSignal) {
        if (!current || typeof MediaRecorder !== "function" || typeof canvas.captureStream !== "function") {
            throw new Error("当前浏览器未启用 WebGL 硬件加速，已自动切换 2D 预演视图；可先拍摄关键帧快照或启用 WebGL 后录制视频。");
        }
        signal.throwIfAborted();
        const duration = current.duration;
        const stream = canvas.captureStream(30);
        const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
        const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6000000 });
        let frame = 0;
        let abort: (() => void) | undefined;
        try {
            const blob = await new Promise<Blob>((resolve, reject) => {
                const chunks: Blob[] = [];
                const started = performance.now();
                const step = (now: number) => {
                    const time = Math.min(duration, (now - started) / 1000);
                    draw(time);
                    onTime(time);
                    if (time >= duration) recorder.stop();
                    else frame = requestAnimationFrame(step);
                };
                abort = () => {
                    if (recorder.state !== "inactive") recorder.stop();
                    reject(new DOMException("已停止录制。", "AbortError"));
                };
                signal.addEventListener("abort", abort, { once: true });
                recorder.ondataavailable = (event) => {
                    if (event.data.size) chunks.push(event.data);
                };
                recorder.onerror = () => reject(new Error("预演录制失败。"));
                recorder.onstop = () => (chunks.length ? resolve(new Blob(chunks, { type: recorder.mimeType })) : reject(new Error("预演未录到任何画面。")));
                recorder.start();
                step(started);
            });
            return { blob, width: canvas.width, height: canvas.height };
        } finally {
            cancelAnimationFrame(frame);
            if (abort) signal.removeEventListener("abort", abort);
            recorder.ondataavailable = null;
            recorder.onerror = null;
            recorder.onstop = null;
            if (recorder.state !== "inactive") recorder.stop();
            stream.getTracks().forEach((track) => track.stop());
            draw();
        }
    }

    return {
        update(next: FilmStageScene) {
            current = next;
            draw();
        },
        configure(next: View) {
            view = next;
            draw();
        },
        reset() {
            unit = 28;
            draw();
        },
        setBackground(image: HTMLImageElement | null, _panorama: boolean) {
            backgroundImage = image;
            draw();
        },
        async snapshot() {
            draw();
            return { blob: await canvasBlob(canvas), width: canvas.width || 1280, height: canvas.height || 720 };
        },
        record,
        dispose() {
            observer.disconnect();
            canvas.removeEventListener("pointerdown", onDown);
            canvas.removeEventListener("pointermove", onMove);
            canvas.removeEventListener("pointerup", onUp);
            canvas.removeEventListener("pointercancel", onUp);
            canvas.removeEventListener("wheel", onWheel);
            canvas.remove();
        },
    };
}

export function createFilmStageRenderer(host: HTMLDivElement, onEdit: (id: string, transform: StageTransform) => void) {
    let renderer: THREE.WebGLRenderer;
    try {
        renderer = createRenderer();
    } catch {
        return createFallback2DFilmStageRenderer(host, onEdit);
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.setAttribute("aria-label", "Three.js 片场视口");
    host.append(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = FRAME_COLOR;
    const world = new THREE.Group();
    const grid = new THREE.GridHelper(42, 42, 0xb8c2d0, 0xd2d8e2);
    grid.layers.set(EDITOR_LAYER);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0xeff2f6, roughness: 0.96 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.008;
    const sun = new THREE.DirectionalLight(0xfff5e6, 2.4);
    sun.position.set(5, 9, 6);
    scene.add(world, floor, grid, new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.8), sun);

    const overhead = new THREE.PerspectiveCamera(44, 1, 0.04, 240);
    overhead.layers.enable(EDITOR_LAYER);
    const orbit = new OrbitControls(overhead, renderer.domElement);
    orbit.maxPolarAngle = Math.PI * 0.495;
    orbit.minDistance = 2;
    orbit.maxDistance = 60;
    const gizmo = new TransformControls(overhead, renderer.domElement);
    const gizmoRoot = gizmo.getHelper();
    gizmoRoot.traverse((child) => child.layers.set(EDITOR_LAYER));
    scene.add(gizmoRoot);

    const entries = new Map<string, StageEntry>();
    let current: FilmStageScene | undefined;
    let view: View = { camera: false, selected: "", tool: "translate", time: 0 };
    let dragging = false;
    let background: THREE.Texture | null = null;
    let disposed = false;
    let recorderController: AbortController | null = null;

    function activeCamera() {
        return current && entries.get(current.activeCameraId)?.camera;
    }

    function applyTime(time: number, keepEdit = false) {
        for (const { model, pivot, camera, helper } of entries.values()) {
            if (!keepEdit || !(dragging && model.id === view.selected)) applyTransform(pivot, interpolateFilmStageTransform(model.keyframes, time, model.transform), !!camera);
            pivot.updateMatrixWorld(true);
            helper?.update();
        }
    }

    function render() {
        if (disposed || !current) return;
        const camera = view.camera ? activeCamera() : overhead;
        if (!camera) return;
        applyTime(view.time, true);
        const width = Math.max(1, host.clientWidth);
        const height = Math.max(1, host.clientHeight);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, width, height);
        if (view.camera) {
            const ratio = STAGE_RATIOS[current.ratio];
            const frameWidth = Math.min(width, height * ratio);
            const frameHeight = frameWidth / ratio;
            renderer.setClearColor(0x191f26);
            renderer.clear();
            renderer.setViewport((width - frameWidth) / 2, (height - frameHeight) / 2, frameWidth, frameHeight);
            renderer.setScissor((width - frameWidth) / 2, (height - frameHeight) / 2, frameWidth, frameHeight);
            renderer.setScissorTest(true);
        }
        renderer.render(scene, camera);
    }

    function resize() {
        const width = Math.max(host.clientWidth, 1);
        const height = Math.max(host.clientHeight, 1);
        renderer.setSize(width, height, false);
        overhead.aspect = width / height;
        overhead.updateProjectionMatrix();
        render();
    }

    function reset() {
        overhead.position.set(6.8, 4.15, 9);
        orbit.target.set(0, 1.05, -0.15);
        orbit.update();
        render();
    }

    orbit.addEventListener("change", render);
    gizmo.addEventListener("objectChange", render);
    gizmo.addEventListener("dragging-changed", (event) => {
        dragging = Boolean(event.value);
        orbit.enabled = !dragging && !view.camera;
        if (dragging || !gizmo.object) return;
        const pivot = gizmo.object;
        const round = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(value * 1000) / 1000));
        onEdit(view.selected, {
            position: pivot.position.toArray().map((value) => round(value, -100, 100)) as StageTransform["position"],
            rotation: [pivot.rotation.x, pivot.rotation.y, pivot.rotation.z].map((value) => round(THREE.MathUtils.radToDeg(value), -360, 360)) as StageTransform["rotation"],
            scale: pivot.scale.toArray() as StageTransform["scale"],
        });
    });
    // The controls' raycaster also needs the gizmo's editor layer for pointer hits.
    gizmo.getRaycaster().layers.enable(EDITOR_LAYER);
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    reset();
    resize();

    function configure(next: View) {
        view = next;
        orbit.enabled = !view.camera && !dragging;
        gizmo.setMode(view.tool);
        const pivot = entries.get(view.selected)?.pivot;
        for (const [id, entry] of entries) {
            if (!entry.helper) continue;
            const materials = Array.isArray(entry.helper.material) ? entry.helper.material : [entry.helper.material];
            for (const material of materials) material.opacity = id === view.selected ? 0.48 : 0.2;
        }
        if (!view.camera && pivot?.visible) {
            if (gizmo.object !== pivot) gizmo.attach(pivot);
        } else if (gizmo.object) gizmo.detach();
        render();
    }

    function update(next: FilmStageScene) {
        current = next;
        const ids = new Set(next.objects.map((object) => object.id));
        const remove = (entry: StageEntry) => {
            if (gizmo.object === entry.pivot) gizmo.detach();
            world.remove(entry.pivot);
            release(entry.pivot);
            if (entry.helper) {
                scene.remove(entry.helper);
                entry.helper.dispose();
            }
        };
        for (const [id, entry] of entries)
            if (!ids.has(id)) {
                remove(entry);
                entries.delete(id);
            }
        for (const object of next.objects) {
            let entry = entries.get(object.id);
            if (!entry || entry.model.kind !== object.kind || entry.model.color !== object.color) {
                if (entry) remove(entry);
                if (object.kind === "camera") {
                    const camera = new THREE.PerspectiveCamera(object.fov, STAGE_RATIOS[next.ratio], 0.05, 240);
                    const helper = new THREE.CameraHelper(new THREE.PerspectiveCamera(object.fov, STAGE_RATIOS[next.ratio], 0.12, 3.5));
                    helper.matrix = camera.matrixWorld;
                    helper.layers.set(EDITOR_LAYER);
                    const frustumColor = new THREE.Color(0xeab308);
                    const coneColor = new THREE.Color(0xf59e0b);
                    helper.setColors(frustumColor, coneColor, new THREE.Color(0xd97706), frustumColor, frustumColor);
                    const materials = Array.isArray(helper.material) ? helper.material : [helper.material];
                    for (const material of materials) {
                        material.transparent = true;
                        material.opacity = 0.65;
                        material.depthWrite = false;
                    }
                    entry = { model: object, pivot: camera, camera, helper };
                    scene.add(helper);
                } else entry = { model: object, pivot: meshFor(object) };
                entries.set(object.id, entry);
                world.add(entry.pivot);
            }
            entry.model = object;
            entry.pivot.visible = object.visible;
            if (entry.camera && entry.helper) {
                entry.camera.fov = object.fov ?? 46;
                entry.camera.aspect = STAGE_RATIOS[next.ratio];
                entry.camera.updateProjectionMatrix();
                const frustum = entry.helper.camera as THREE.PerspectiveCamera;
                frustum.fov = entry.camera.fov;
                frustum.aspect = entry.camera.aspect;
                frustum.updateProjectionMatrix();
                entry.helper.visible = object.visible;
            }
        }
        configure(view);
    }

    function setBackground(image: HTMLImageElement | null, panorama: boolean) {
        background?.dispose();
        background = image ? new THREE.Texture(image) : null;
        if (background) {
            background.colorSpace = THREE.SRGBColorSpace;
            if (panorama) background.mapping = THREE.EquirectangularReflectionMapping;
            background.needsUpdate = true;
        }
        scene.background = background ?? FRAME_COLOR;
        render();
    }

    function outputRenderer(width: number) {
        const camera = activeCamera();
        if (!current || !camera) throw new Error("请先选定一个机位。");
        const size = dimensions(width, STAGE_RATIOS[current.ratio]);
        const output = createRenderer();
        output.setSize(size.width, size.height);
        return { output, camera, ...size };
    }

    async function snapshot() {
        const { output, camera, width, height } = outputRenderer(current?.ratio === "9:16" ? 1080 : 1920);
        try {
            applyTime(view.time);
            output.render(scene, camera);
            return { blob: await canvasBlob(output.domElement), width, height };
        } finally {
            output.dispose();
            output.forceContextLoss();
        }
    }

    async function record(onTime: (time: number) => void, signal: AbortSignal) {
        if (!current || typeof MediaRecorder !== "function" || typeof HTMLCanvasElement.prototype.captureStream !== "function") throw new Error("当前浏览器不支持预演录制。可截取定帧。");
        const { output, camera, width, height } = outputRenderer(current.ratio === "9:16" ? 720 : 1280);
        const duration = current.duration;
        const controller = new AbortController();
        const cancel = () => controller.abort();
        const stream = output.domElement.captureStream(30);
        recorderController = controller;
        signal.addEventListener("abort", cancel, { once: true });
        if (signal.aborted) cancel();
        let frame = 0;
        let recorder: MediaRecorder | undefined;
        let stopRecording: (() => void) | undefined;
        try {
            controller.signal.throwIfAborted();
            const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
            const activeRecorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6000000 });
            recorder = activeRecorder;
            const blob = await new Promise<Blob>((resolve, reject) => {
                const chunks: Blob[] = [];
                const started = performance.now();
                const draw = (now: number) => {
                    try {
                        const time = Math.min(duration, (now - started) / 1000);
                        applyTime(time);
                        output.render(scene, camera);
                        onTime(time);
                        if (time >= duration) activeRecorder.stop();
                        else frame = requestAnimationFrame(draw);
                    } catch (error) {
                        reject(error);
                    }
                };
                stopRecording = () => {
                    if (activeRecorder.state !== "inactive") activeRecorder.stop();
                    reject(new DOMException("已停止录制。", "AbortError"));
                };
                controller.signal.addEventListener("abort", stopRecording, { once: true });
                activeRecorder.ondataavailable = (event) => {
                    if (event.data.size) chunks.push(event.data);
                };
                activeRecorder.onerror = () => reject(new Error("预演录制失败。"));
                activeRecorder.onstop = () => (chunks.length ? resolve(new Blob(chunks, { type: activeRecorder.mimeType })) : reject(new Error("预演未录到任何画面。")));
                activeRecorder.start();
                draw(started);
            });
            return { blob, width, height };
        } finally {
            cancelAnimationFrame(frame);
            if (stopRecording) controller.signal.removeEventListener("abort", stopRecording);
            if (recorder) {
                recorder.ondataavailable = null;
                recorder.onerror = null;
                recorder.onstop = null;
                if (recorder.state !== "inactive") recorder.stop();
            }
            stream.getTracks().forEach((track) => track.stop());
            signal.removeEventListener("abort", cancel);
            recorderController = null;
            output.dispose();
            output.forceContextLoss();
            render();
        }
    }

    return {
        update,
        configure,
        reset,
        setBackground,
        snapshot,
        record,
        dispose() {
            disposed = true;
            recorderController?.abort();
            observer.disconnect();
            gizmo.dispose();
            orbit.dispose();
            for (const entry of entries.values()) entry.helper?.dispose();
            release(world);
            release(floor);
            release(grid);
            background?.dispose();
            renderer.dispose();
            renderer.forceContextLoss();
            renderer.domElement.remove();
        },
    };
}
