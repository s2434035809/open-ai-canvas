import { App, Button } from "antd";
import { Camera } from "lucide-react";
import * as THREE from "three";
import { GLTFLoader, OBJLoader, OrbitControls } from "three-stdlib";
import { useCallback, useEffect, useRef, useState } from "react";

import { canvasToBlob, ToolUploadDropzone, ToolWorkspaceShell, type ToolExportPayload } from "../tool-workspace-shell";

type ShadeMode = "standard" | "clay" | "wireframe" | "normal";

function applyShadeMode(root: THREE.Object3D, mode: ShadeMode) {
    root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (!obj.userData.__origMaterial) {
            obj.userData.__origMaterial = obj.material;
        }
        if (mode === "standard") {
            obj.material = obj.userData.__origMaterial;
        } else if (mode === "clay") {
            obj.material = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.65, metalness: 0.08 });
        } else if (mode === "wireframe") {
            obj.material = new THREE.MeshBasicMaterial({ color: 0x3b82f6, wireframe: true });
        } else if (mode === "normal") {
            obj.material = new THREE.MeshNormalMaterial();
        }
    });
}

function centerAndScaleObject(object: THREE.Object3D) {
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = 2.4 / maxDim;
    object.scale.setScalar(scale);
    object.position.sub(center.multiplyScalar(scale));
}

export default function Model3dViewerTool() {
    const { message } = App.useApp();
    const [modelName, setModelName] = useState("示例几何体 (TorusKnot)");
    const [shadeMode, setShadeMode] = useState<ShadeMode>("standard");
    const [autoRotate, setAutoRotate] = useState(true);
    const [bgColor, setBgColor] = useState("#18181b");
    const mountRef = useRef<HTMLDivElement>(null);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const modelGroupRef = useRef<THREE.Group | null>(null);
    const autoRef = useRef(true);

    useEffect(() => {
        autoRef.current = autoRotate;
    }, [autoRotate]);

    useEffect(() => {
        if (sceneRef.current) {
            sceneRef.current.background = new THREE.Color(bgColor);
        }
    }, [bgColor]);

    useEffect(() => {
        if (modelGroupRef.current) {
            applyShadeMode(modelGroupRef.current, shadeMode);
        }
    }, [shadeMode]);

    useEffect(() => {
        const container = mountRef.current;
        if (!container) return;
        const w = Math.max(360, container.clientWidth || 780);
        const h = Math.max(360, container.clientHeight || 520);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(bgColor);
        sceneRef.current = scene;

        const camera = new THREE.PerspectiveCamera(42, w / h, 0.05, 100);
        camera.position.set(0, 1.1, 4.2);
        cameraRef.current = camera;

        const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
        renderer.setSize(w, h);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        container.innerHTML = "";
        container.appendChild(renderer.domElement);
        rendererRef.current = renderer;

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controlsRef.current = controls;

        scene.add(new THREE.AmbientLight(0xffffff, 0.9));
        const keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
        keyLight.position.set(4, 6, 5);
        scene.add(keyLight);
        const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.7);
        rimLight.position.set(-5, 3, -4);
        scene.add(rimLight);
        scene.add(new THREE.GridHelper(6, 12, 0x3f3f46, 0x27272a));

        const group = new THREE.Group();
        const sampleMesh = new THREE.Mesh(new THREE.TorusKnotGeometry(0.8, 0.28, 128, 32), new THREE.MeshStandardMaterial({ color: 0x60a5fa, roughness: 0.35, metalness: 0.45 }));
        sampleMesh.position.y = 0.2;
        group.add(sampleMesh);
        scene.add(group);
        modelGroupRef.current = group;

        let raf = 0;
        const animate = () => {
            raf = requestAnimationFrame(animate);
            if (autoRef.current && modelGroupRef.current) {
                modelGroupRef.current.rotation.y += 0.006;
            }
            controls.update();
            renderer.render(scene, camera);
        };
        raf = requestAnimationFrame(animate);

        return () => {
            cancelAnimationFrame(raf);
            controls.dispose();
            renderer.dispose();
            rendererRef.current = null;
        };
    }, []);

    const handleLoadModel = async (files: File[]) => {
        const file = files[0];
        if (!file || !modelGroupRef.current) return;
        const lower = file.name.toLowerCase();
        const url = URL.createObjectURL(file);
        try {
            let loaded: THREE.Object3D;
            if (lower.endsWith(".glb") || lower.endsWith(".gltf")) {
                const gltf = await new GLTFLoader().loadAsync(url);
                loaded = gltf.scene;
            } else if (lower.endsWith(".obj")) {
                loaded = await new OBJLoader().loadAsync(url);
            } else {
                message.error("仅支持 .glb / .gltf / .obj 格式 3D 模型");
                return;
            }
            centerAndScaleObject(loaded);
            modelGroupRef.current.clear();
            modelGroupRef.current.rotation.set(0, 0, 0);
            modelGroupRef.current.add(loaded);
            applyShadeMode(modelGroupRef.current, shadeMode);
            setModelName(file.name);
            message.success(`已加载 3D 模型：${file.name}`);
        } catch (err) {
            message.error(err instanceof Error ? err.message : "模型加载失败");
        } finally {
            URL.revokeObjectURL(url);
        }
    };

    const setCameraPreset = (pos: [number, number, number]) => {
        if (!cameraRef.current || !controlsRef.current) return;
        setAutoRotate(false);
        cameraRef.current.position.set(pos[0], pos[1], pos[2]);
        controlsRef.current.target.set(0, 0, 0);
        controlsRef.current.update();
    };

    const captureFourViewSheet = async (): Promise<ToolExportPayload | null> => {
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const camera = cameraRef.current;
        const controls = controlsRef.current;
        if (!renderer || !scene || !camera || !controls) return null;

        const savedPos = camera.position.clone();
        const savedRotY = modelGroupRef.current?.rotation.y || 0;
        if (modelGroupRef.current) modelGroupRef.current.rotation.y = 0;

        const views: Array<{ label: string; pos: [number, number, number] }> = [
            { label: "正视图 Front", pos: [0, 0.2, 4.2] },
            { label: "侧视图 Side", pos: [4.2, 0.2, 0] },
            { label: "背视图 Back", pos: [0, 0.2, -4.2] },
            { label: "顶视图 Top", pos: [0, 4.4, 0.01] },
        ];
        const cellW = renderer.domElement.width;
        const cellH = renderer.domElement.height;
        const sheet = document.createElement("canvas");
        sheet.width = cellW * 2;
        sheet.height = cellH * 2;
        const ctx = sheet.getContext("2d");
        if (!ctx) return null;

        views.forEach((v, idx) => {
            camera.position.set(...v.pos);
            camera.lookAt(0, 0, 0);
            renderer.render(scene, camera);
            const col = idx % 2;
            const row = Math.floor(idx / 2);
            ctx.drawImage(renderer.domElement, col * cellW, row * cellH);
            ctx.fillStyle = "rgba(0,0,0,0.55)";
            ctx.fillRect(col * cellW + 14, row * cellH + 14, 150, 30);
            ctx.fillStyle = "#ffffff";
            ctx.font = "600 14px -apple-system, sans-serif";
            ctx.fillText(v.label, col * cellW + 24, row * cellH + 34);
        });

        camera.position.copy(savedPos);
        if (modelGroupRef.current) modelGroupRef.current.rotation.y = savedRotY;
        controls.update();

        const blob = await canvasToBlob(sheet, "image/png");
        return {
            blob,
            filename: `${modelName.replace(/\.[^/.]+$/, "")}-4view.png`,
            kind: "image",
            width: sheet.width,
            height: sheet.height,
        };
    };

    const getExportPayload = useCallback(async (): Promise<ToolExportPayload | null> => {
        if (!rendererRef.current) return null;
        const blob = await canvasToBlob(rendererRef.current.domElement, "image/png");
        return {
            blob,
            filename: `${modelName.replace(/\.[^/.]+$/, "")}-shot.png`,
            kind: "image",
            width: rendererRef.current.domElement.width,
            height: rendererRef.current.domElement.height,
        };
    }, [modelName]);

    const panel = (
        <>
            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>导入 3D 模型</span>
                </div>
                <ToolUploadDropzone accept=".glb,.gltf,.obj" label={modelName} hint="支持 .glb / .gltf / .obj，拖拽鼠标旋转滚轮缩放" onFiles={handleLoadModel} />
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>着色模式</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    {(
                        [
                            { id: "standard", label: "原材质" },
                            { id: "clay", label: "白模 Clay" },
                            { id: "wireframe", label: "线框 Wire" },
                            { id: "normal", label: "法线 Normal" },
                        ] as const
                    ).map((m) => (
                        <button key={m.id} type="button" className={`tool-ws-choice-btn${shadeMode === m.id ? " is-active" : ""}`} onClick={() => setShadeMode(m.id)}>
                            {m.label}
                        </button>
                    ))}
                </div>
            </div>

            <div className="tool-ws-section">
                <div className="tool-ws-section-label">
                    <span>标准机位预设</span>
                </div>
                <div className="tool-ws-choice-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    <button type="button" className="tool-ws-choice-btn" onClick={() => setCameraPreset([0, 0.2, 4.2])}>
                        正面 Front
                    </button>
                    <button type="button" className="tool-ws-choice-btn" onClick={() => setCameraPreset([4.2, 0.2, 0])}>
                        侧面 Side
                    </button>
                    <button type="button" className="tool-ws-choice-btn" onClick={() => setCameraPreset([0, 0.2, -4.2])}>
                        背面 Back
                    </button>
                    <button type="button" className="tool-ws-choice-btn" onClick={() => setCameraPreset([2.8, 2.2, 3.0])}>
                        3/4 透视
                    </button>
                </div>
                <div className="tool-ws-row" style={{ marginTop: 8 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" }}>
                        <input type="checkbox" checked={autoRotate} onChange={(e) => setAutoRotate(e.target.checked)} />
                        <span>自动展台旋转</span>
                    </label>
                    <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} style={{ width: 28, height: 22, border: "none", background: "transparent", cursor: "pointer" }} />
                </div>
            </div>
        </>
    );

    const stage = <div ref={mountRef} className="tool-ws-stage-canvas" style={{ minHeight: 460 }} />;

    return (
        <ToolWorkspaceShell
            title="3D 模型预览与多视图抓拍"
            description="加载 GLB/OBJ 模型，切换白模/线框并抓拍单帧或四视图。"
            panel={panel}
            stage={stage}
            getExportPayload={getExportPayload}
            exportLabel="抓取当前视角"
            extraActions={
                <Button
                    icon={<Camera className="size-4" />}
                    onClick={async () => {
                        const payload = await captureFourViewSheet();
                        if (!payload) return;
                        const url = URL.createObjectURL(payload.blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = payload.filename;
                        a.click();
                        URL.revokeObjectURL(url);
                        message.success(`已导出四视图拼图 ${payload.filename}`);
                    }}
                >
                    导出四视图
                </Button>
            }
        />
    );
}
