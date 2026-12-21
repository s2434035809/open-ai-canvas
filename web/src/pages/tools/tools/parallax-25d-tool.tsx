import * as THREE from "three";
import { useCallback, useEffect, useRef, useState } from "react";

import { useConsumeToolHandoff } from "../tool-handoff-store";
import { canvasToBlob, loadImageFromFile, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

function buildAutoDepthCanvas(img: HTMLImageElement): HTMLCanvasElement {
    const c = document.createElement("canvas");
    const scale = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
    c.width = Math.max(2, Math.round(img.naturalWidth * scale));
    c.height = Math.max(2, Math.round(img.naturalHeight * scale));
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return c;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const id = ctx.getImageData(0, 0, c.width, c.height);
    const d = id.data;
    // Combine luminance + gentle radial center prominence for natural 2.5D poster relief
    for (let y = 0; y < c.height; y++) {
        const ny = (y / c.height - 0.5) * 2;
        for (let x = 0; x < c.width; x++) {
            const nx = (x / c.width - 0.5) * 2;
            const radial = Math.max(0, 1 - Math.hypot(nx, ny) * 0.72);
            const i = (y * c.width + x) * 4;
            const luma = (0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!) / 255;
            const depth = Math.max(0, Math.min(255, Math.round((luma * 0.55 + radial * 0.45) * 255)));
            d[i] = depth;
            d[i + 1] = depth;
            d[i + 2] = depth;
            d[i + 3] = 255;
        }
    }
    ctx.putImageData(id, 0, 0);
    return c;
}

export default function Parallax25dTool() {
    const [poster, setPoster] = useState<{ img: HTMLImageElement; url: string; name: string; width: number; height: number } | null>(null);
    const [depthImg, setDepthImg] = useState<{ img: HTMLImageElement; url: string; name: string } | null>(null);
    const [strength, setStrength] = useState(0.035);
    const [autoOrbit, setAutoOrbit] = useState(true);
    const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
    const mountRef = useRef<HTMLDivElement>(null);

    useConsumeToolHandoff("parallax-poster", async (file) => {
        const loaded = await loadImageFromFile(file);
        setPoster({ ...loaded, name: file.name });
    });
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const uniformRef = useRef<{ uMouse: { value: THREE.Vector2 }; uStrength: { value: number } } | null>(null);
    const mouseRef = useRef({ x: 0, y: 0 });
    const autoRef = useRef(true);

    useEffect(() => {
        mouseRef.current = mousePos;
    }, [mousePos]);

    useEffect(() => {
        autoRef.current = autoOrbit;
    }, [autoOrbit]);

    useEffect(() => {
        if (uniformRef.current) {
            uniformRef.current.uStrength.value = strength;
        }
    }, [strength]);

    useEffect(() => {
        return () => {
            if (poster?.url) URL.revokeObjectURL(poster.url);
        };
    }, [poster]);

    useEffect(() => {
        return () => {
            if (depthImg?.url) URL.revokeObjectURL(depthImg.url);
        };
    }, [depthImg]);

    useEffect(() => {
        if (!poster || !mountRef.current) return;
        const container = mountRef.current;
        const aspect = poster.width / Math.max(1, poster.height);
        const maxW = Math.min(container.clientWidth - 32 || 760, 820);
        const maxH = Math.min(container.clientHeight - 32 || 540, 620);
        let renderW = maxW;
        let renderH = renderW / aspect;
        if (renderH > maxH) {
            renderH = maxH;
            renderW = renderH * aspect;
        }
        renderW = Math.max(240, Math.round(renderW));
        renderH = Math.max(240, Math.round(renderH));

        const scene = new THREE.Scene();
        const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
        renderer.setSize(renderW, renderH);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        container.innerHTML = "";
        container.appendChild(renderer.domElement);
        renderer.domElement.style.borderRadius = "10px";
        rendererRef.current = renderer;

        const colorTex = new THREE.Texture(poster.img);
        colorTex.needsUpdate = true;
        colorTex.minFilter = THREE.LinearFilter;

        const depthSource = depthImg ? depthImg.img : buildAutoDepthCanvas(poster.img);
        const depthTex = new THREE.Texture(depthSource);
        depthTex.needsUpdate = true;
        depthTex.minFilter = THREE.LinearFilter;

        const uniforms = {
            uImage: { value: colorTex },
            uDepth: { value: depthTex },
            uMouse: { value: new THREE.Vector2(0, 0) },
            uStrength: { value: strength },
        };
        uniformRef.current = uniforms;

        const material = new THREE.ShaderMaterial({
            uniforms,
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform sampler2D uImage;
                uniform sampler2D uDepth;
                uniform vec2 uMouse;
                uniform float uStrength;
                varying vec2 vUv;
                void main() {
                    float depth = texture2D(uDepth, vUv).r;
                    vec2 offset = uMouse * (depth - 0.5) * uStrength;
                    vec2 uv = clamp(vUv + offset, 0.002, 0.998);
                    gl_FragColor = texture2D(uImage, uv);
                }
            `,
        });

        const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
        scene.add(quad);

        let raf = 0;
        const start = performance.now();
        const animate = (now: number) => {
            raf = requestAnimationFrame(animate);
            if (autoRef.current) {
                const t = (now - start) * 0.0014;
                uniforms.uMouse.value.set(Math.sin(t) * 0.85, Math.cos(t * 0.7) * 0.45);
            } else {
                uniforms.uMouse.value.lerp(new THREE.Vector2(mouseRef.current.x, mouseRef.current.y), 0.14);
            }
            renderer.render(scene, camera);
        };
        raf = requestAnimationFrame(animate);

        return () => {
            cancelAnimationFrame(raf);
            colorTex.dispose();
            depthTex.dispose();
            material.dispose();
            quad.geometry.dispose();
            renderer.dispose();
            rendererRef.current = null;
        };
    }, [depthImg, poster]);

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!rendererRef.current || !poster) return null;
        const blob = await canvasToBlob(rendererRef.current.domElement, "image/png");
        return {
            blob,
            filename: `${poster.name.replace(/\.[^/.]+$/, "")}-25d.png`,
            kind: "image",
            width: rendererRef.current.domElement.width,
            height: rendererRef.current.domElement.height,
        };
    }, [poster]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>海报主图</span>
                </div>
                <ToolUploadDropzone
                    label={poster ? "更换 2D 海报" : "上传 2D 海报或场景图"}
                    hint="未上传深度图时自动估算中心景深位移"
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setPoster({ ...loaded, name: files[0].name });
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>自定义深度图（可选）</span>
                </div>
                <ToolUploadDropzone
                    label={depthImg ? `已加载深度图：${depthImg.name}` : "上传黑白深度图（白近黑远）"}
                    hint="导入外部 Depth Map 可获得更精准的前后景分离"
                    onFiles={async (files) => {
                        if (!files[0]) return;
                        const loaded = await loadImageFromFile(files[0]);
                        setDepthImg({ img: loaded.img, url: loaded.url, name: files[0].name });
                    }}
                />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>视差控制</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    <button type="button" className={`tool-ws-choice-btn${autoOrbit ? " is-active" : ""}`} onClick={() => setAutoOrbit(true)}>
                        自动环绕
                    </button>
                    <button type="button" className={`tool-ws-choice-btn${!autoOrbit ? " is-active" : ""}`} onClick={() => setAutoOrbit(false)}>
                        鼠标跟随
                    </button>
                </div>
                <div className="tool-ws-slider-row" style={{ marginTop: 8 }}>
                    <div className="tool-ws-slider-head">
                        <span>视差深度强度</span>
                        <span className="tool-ws-mono">{Math.round(strength * 1000)}</span>
                    </div>
                    <input type="range" className="tool-ws-range" min={0.005} max={0.09} step={0.002} value={strength} onChange={(e) => setStrength(Number(e.target.value))} />
                </div>
            </div>
        </>
    );

    const stage = (
        <div
            ref={mountRef}
            className="tool-ws-stage-canvas"
            style={{ padding: 20, cursor: autoOrbit ? "default" : "move" }}
            onPointerMove={(e) => {
                if (autoOrbit) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
                const ny = -((e.clientY - rect.top) / rect.height - 0.5) * 2;
                setMousePos({ x: nx, y: ny });
            }}
        >
            {!poster ? (
                <div style={{ maxWidth: 380, width: "100%" }}>
                    <ToolUploadDropzone
                        label="拖入海报生成 Three.js 2.5D 立体视差"
                        hint="支持自动环绕与鼠标跟随视角，随时抓取当前帧送到画布"
                        onFiles={async (files) => {
                            if (!files[0]) return;
                            const loaded = await loadImageFromFile(files[0]);
                            setPoster({ ...loaded, name: files[0].name });
                        }}
                    />
                </div>
            ) : null}
        </div>
    );

    return <ToolWorkspaceShell title="2.5D 视差海报" description="基于 Three.js 深度位移实时渲染 2.5D 视差效果并抓帧导出。" panel={panel} stage={stage} getExportPayload={getExportPayload} exportDisabled={!poster} exportLabel="抓取当前帧" />;
}
