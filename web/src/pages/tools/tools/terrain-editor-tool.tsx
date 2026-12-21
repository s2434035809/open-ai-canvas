import { Button } from "antd";
import { Shuffle } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three-stdlib";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

function noise2d(x: number, y: number, seed: number) {
    const n = Math.sin(x * 127.1 + y * 311.7 + seed * 53.3) * 43758.5453;
    return n - Math.floor(n);
}

function fbm(x: number, y: number, seed: number) {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    for (let o = 0; o < 4; o++) {
        const ix = Math.floor(x * freq);
        const iy = Math.floor(y * freq);
        const fx = x * freq - ix;
        const fy = y * freq - iy;
        const u = fx * fx * (3 - 2 * fx);
        const v = fy * fy * (3 - 2 * fy);
        const a = noise2d(ix, iy, seed + o * 7);
        const b = noise2d(ix + 1, iy, seed + o * 7);
        const c = noise2d(ix, iy + 1, seed + o * 7);
        const d = noise2d(ix + 1, iy + 1, seed + o * 7);
        val += amp * (a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v);
        freq *= 2.05;
        amp *= 0.5;
    }
    return val;
}

export default function TerrainEditorTool() {
    const [seed, setSeed] = useState(3);
    const [heightScale, setHeightScale] = useState(1.4);
    const [roughness, setRoughness] = useState(3.2);
    const [wireframe, setWireframe] = useState(false);
    const mountRef = useRef<HTMLDivElement>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);

    const buildHeightData = useCallback(
        (res: number) => {
            const arr = new Float32Array(res * res);
            for (let y = 0; y < res; y++) {
                for (let x = 0; x < res; x++) {
                    const nx = (x / res) * roughness;
                    const ny = (y / res) * roughness;
                    arr[y * res + x] = fbm(nx, ny, seed);
                }
            }
            return arr;
        },
        [roughness, seed],
    );

    useEffect(() => {
        const container = mountRef.current;
        if (!container) return;
        const w = Math.max(360, container.clientWidth || 780);
        const h = Math.max(360, container.clientHeight || 520);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color("#111318");
        const camera = new THREE.PerspectiveCamera(44, w / h, 0.1, 100);
        camera.position.set(4.5, 3.8, 4.5);

        const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
        renderer.setSize(w, h);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        container.innerHTML = "";
        container.appendChild(renderer.domElement);
        rendererRef.current = renderer;

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;

        scene.add(new THREE.AmbientLight(0xffffff, 0.65));
        const sun = new THREE.DirectionalLight(0xfff7ed, 1.5);
        sun.position.set(5, 8, 4);
        scene.add(sun);

        const segs = 96;
        const geo = new THREE.PlaneGeometry(6, 6, segs, segs);
        geo.rotateX(-Math.PI / 2);
        const pos = geo.attributes.position as THREE.BufferAttribute;
        const colors = new Float32Array(pos.count * 3);
        const heights = buildHeightData(segs + 1);

        for (let i = 0; i < pos.count; i++) {
            const hVal = heights[i] || 0;
            pos.setY(i, (hVal - 0.35) * heightScale * 2.2);
            // Elevation-based biome vertex coloring
            const col = new THREE.Color(hVal < 0.32 ? "#2563eb" : hVal < 0.45 ? "#4d7c0f" : hVal < 0.7 ? "#78716c" : "#f8fafc");
            colors[i * 3] = col.r;
            colors[i * 3 + 1] = col.g;
            colors[i * 3 + 2] = col.b;
        }
        geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        geo.computeVertexNormals();

        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, wireframe });
        const mesh = new THREE.Mesh(geo, mat);
        scene.add(mesh);

        let raf = 0;
        const animate = () => {
            raf = requestAnimationFrame(animate);
            controls.update();
            renderer.render(scene, camera);
        };
        raf = requestAnimationFrame(animate);

        return () => {
            cancelAnimationFrame(raf);
            controls.dispose();
            geo.dispose();
            mat.dispose();
            renderer.dispose();
            rendererRef.current = null;
        };
    }, [buildHeightData, heightScale, wireframe]);

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        // Export crisp 512x512 grayscale heightmap PNG ready for Unity / Unreal / Blender
        const res = 512;
        const heights = buildHeightData(res);
        const c = document.createElement("canvas");
        c.width = res;
        c.height = res;
        const ctx = c.getContext("2d");
        if (!ctx) return null;
        const id = ctx.createImageData(res, res);
        for (let i = 0; i < heights.length; i++) {
            const v = Math.max(0, Math.min(255, Math.round(heights[i]! * 255)));
            id.data[i * 4] = v;
            id.data[i * 4 + 1] = v;
            id.data[i * 4 + 2] = v;
            id.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(id, 0, 0);
        const blob = await canvasToBlob(c, "image/png");
        return { blob, filename: `terrain-heightmap-s${seed}.png`, kind: "image", width: res, height: res };
    }, [buildHeightData, seed]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>程序化 3D 地形参数</span>
                    <Button size="small" type="text" icon={<Shuffle className="size-3.5" />} onClick={() => setSeed((s) => s + 1)}>
                        随机地貌
                    </Button>
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>山峰起伏高度</span>
                        <span className="tool-ws-mono">{heightScale.toFixed(1)}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0.3} max={3.0} step={0.1} value={heightScale} onChange={(e) => setHeightScale(Number(e.target.value))} />
                </div>
                <div className="tool-ws-slider-row">
                    <div className="tool-ws-slider-head">
                        <span>地形噪波频率</span>
                        <span className="tool-ws-mono">{roughness.toFixed(1)}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={1.2} max={8.0} step={0.2} value={roughness} onChange={(e) => setRoughness(Number(e.target.value))} />
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, cursor: "pointer" }}>
                    <input type="checkbox" checked={wireframe} onChange={(e) => setWireframe(e.target.checked)} />
                    <span>显示 3D 线框网格</span>
                </label>
            </div>
        </>
    );

    const stage = <div ref={mountRef} className="tool-ws-stage-canvas" style={{ minHeight: 460 }} />;

    return <ToolWorkspaceShell title="地形编辑" description="程序化生成与 3D 预览地貌，导出引擎通用的灰度高度图 PNG。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportLabel="导出高度图 PNG" />;
}
