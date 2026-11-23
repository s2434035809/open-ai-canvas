import { cropGeometry, sampleColorCubeInto, type ColorCrop, type ColorCube, type RGB } from "./color-grading";

export type ColorSource = HTMLImageElement | HTMLVideoElement;
export type ColorPreview = "original" | "graded" | "split";
type CropGeometry = ReturnType<typeof cropGeometry>;
type DrawOptions = { maxEdge?: number; mode?: ColorPreview; split?: number };
type ColorRenderer = {
    canvas: HTMLCanvasElement;
    backend: "webgl2" | "canvas2d";
    draw: (source: ColorSource, crop: ColorCrop, cube: ColorCube, options?: DrawOptions) => void;
    dispose: () => void;
};

export function mediaSize(source: ColorSource) {
    return source instanceof HTMLVideoElement ? { width: source.videoWidth, height: source.videoHeight } : { width: source.naturalWidth, height: source.naturalHeight };
}

function outputSize(geometry: CropGeometry, maxEdge: number | undefined, maxPixels = Infinity) {
    const { outputWidth, outputHeight } = geometry;
    const scale = Math.min(1, (maxEdge ?? Infinity) / Math.max(outputWidth, outputHeight), Math.sqrt(maxPixels / (outputWidth * outputHeight)));
    return { width: Math.max(1, Math.round(outputWidth * scale)), height: Math.max(1, Math.round(outputHeight * scale)) };
}

function resize(canvas: HTMLCanvasElement, width: number, height: number) {
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
}

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    uv = vec2(p.x, 1.0 - p.y);
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
out vec4 outColor;
uniform sampler2D sourceFrame;
uniform sampler3D grade;
uniform vec4 cropRect;
uniform int rotation;
uniform bvec2 mirror;
uniform float cubeSize;
uniform float originalEdge;
void main() {
    vec2 pt = vec2(mirror.x ? 1.0 - uv.x : uv.x, mirror.y ? 1.0 - uv.y : uv.y);
    if (rotation == 90) pt = vec2(pt.y, 1.0 - pt.x);
    else if (rotation == 180) pt = 1.0 - pt;
    else if (rotation == 270) pt = vec2(1.0 - pt.y, pt.x);
    vec4 pixel = texture(sourceFrame, cropRect.xy + cropRect.zw * pt);
    if (uv.x >= originalEdge) {
        vec3 colorIndex = (pixel.rgb * (cubeSize - 1.0) + 0.5) / cubeSize;
        pixel.rgb = texture(grade, colorIndex).rgb;
    }
    outColor = pixel;
}`;

function compileShader(gl: WebGL2RenderingContext, type: GLenum, source: string) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("无法分配调色着色器");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const details = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(details || "无法编译调色着色器");
    }
    return shader;
}

function originalEdge(mode: ColorPreview | undefined, split = 0.5) {
    return mode === "original" ? 1 : mode === "split" ? split : 0;
}

function createWebGlRenderer(forExport: boolean): ColorRenderer | undefined {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, premultipliedAlpha: false, preserveDrawingBuffer: forExport, failIfMajorPerformanceCaveat: true });
    if (!gl) return;
    const lose = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
    try {
        const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX);
        const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT);
        const program = gl.createProgram();
        const mediaTexture = gl.createTexture();
        const lutTexture = gl.createTexture();
        if (!program || !mediaTexture || !lutTexture) throw new Error("无法分配 WebGL 调色资源");
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || "无法组装调色着色器");
        gl.useProgram(program);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.uniform1i(gl.getUniformLocation(program, "sourceFrame"), 0);
        gl.uniform1i(gl.getUniformLocation(program, "grade"), 1);
        const cropLocation = gl.getUniformLocation(program, "cropRect");
        const rotationLocation = gl.getUniformLocation(program, "rotation");
        const mirrorLocation = gl.getUniformLocation(program, "mirror");
        const cubeSizeLocation = gl.getUniformLocation(program, "cubeSize");
        const edgeLocation = gl.getUniformLocation(program, "originalEdge");
        const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, mediaTexture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_3D, lutTexture);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

        let activeCube: ColorCube | undefined;
        let activeSource: ColorSource | undefined;
        let videoFrame = -1;
        let videoWidth = 0;
        let videoHeight = 0;
        let disposed = false;
        return {
            canvas,
            backend: "webgl2",
            draw(source, crop, cube, options = {}) {
                if (disposed || gl.isContextLost()) throw new Error("WebGL 调色上下文已中断");
                const { width: sourceWidth, height: sourceHeight } = mediaSize(source);
                if (sourceWidth > maxTexture || sourceHeight > maxTexture) throw new Error("媒体尺寸超过当前 WebGL 纹理上限");
                const region = cropGeometry(sourceWidth, sourceHeight, crop);
                const { width, height } = outputSize(region, options.maxEdge);
                resize(canvas, width, height);
                gl.viewport(0, 0, width, height);
                if (activeCube !== cube) {
                    const packed = new Uint32Array(cube.values.length / 3);
                    for (let index = 0; index < packed.length; index++) {
                        const r = Math.round(cube.values[index * 3]! * 1023);
                        const g = Math.round(cube.values[index * 3 + 1]! * 1023);
                        const b = Math.round(cube.values[index * 3 + 2]! * 1023);
                        packed[index] = (3 << 30) | (b << 20) | (g << 10) | r;
                    }
                    gl.activeTexture(gl.TEXTURE1);
                    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB10_A2, cube.size, cube.size, cube.size, 0, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, packed);
                    gl.uniform1f(cubeSizeLocation, cube.size);
                    activeCube = cube;
                }
                const frame = source instanceof HTMLVideoElement ? source.currentTime : -1;
                if (activeSource !== source || videoFrame !== frame) {
                    gl.activeTexture(gl.TEXTURE0);
                    if (activeSource === source && videoWidth === sourceWidth && videoHeight === sourceHeight) {
                        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
                    } else {
                        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
                        activeSource = source;
                        videoWidth = sourceWidth;
                        videoHeight = sourceHeight;
                    }
                    videoFrame = frame;
                }
                gl.uniform4f(cropLocation, region.x / sourceWidth, region.y / sourceHeight, region.width / sourceWidth, region.height / sourceHeight);
                gl.uniform1i(rotationLocation, crop.rotation);
                gl.uniform2i(mirrorLocation, Number(crop.flipH), Number(crop.flipV));
                gl.uniform1f(edgeLocation, originalEdge(options.mode, options.split));
                gl.drawArrays(gl.TRIANGLES, 0, 3);
                const fault = gl.getError();
                if (fault !== gl.NO_ERROR) throw new Error(`WebGL 调色失败 (${fault})`);
            },
            dispose() {
                if (disposed) return;
                disposed = true;
                gl.deleteTexture(mediaTexture);
                gl.deleteTexture(lutTexture);
                gl.deleteProgram(program);
                lose();
                canvas.width = canvas.height = 0;
            },
        };
    } catch {
        lose();
        return undefined;
    }
}

function createCanvasRenderer(forExport: boolean): ColorRenderer {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("浏览器无法创建 Canvas2D 调色画布");
    const rgb: RGB = [0, 0, 0];
    return {
        canvas,
        backend: "canvas2d",
        draw(source, crop, cube, options = {}) {
            const sourceSize = mediaSize(source);
            const region = cropGeometry(sourceSize.width, sourceSize.height, crop);
            const { width, height } = outputSize(region, options.maxEdge, forExport ? Infinity : 220_000);
            resize(canvas, width, height);
            ctx.clearRect(0, 0, width, height);
            ctx.imageSmoothingQuality = "high";
            ctx.save();
            ctx.translate(width / 2, height / 2);
            ctx.scale(crop.flipH ? -1 : 1, crop.flipV ? -1 : 1);
            ctx.rotate((crop.rotation * Math.PI) / 180);
            const swapped = crop.rotation === 90 || crop.rotation === 270;
            const renderWidth = swapped ? height : width;
            const renderHeight = swapped ? width : height;
            ctx.drawImage(source, region.x, region.y, region.width, region.height, -renderWidth / 2, -renderHeight / 2, renderWidth, renderHeight);
            ctx.restore();
            const left = Math.round(width * originalEdge(options.mode, options.split));
            if (left >= width) return;
            const pixels = ctx.getImageData(left, 0, width - left, height);
            const { data } = pixels;
            for (let i = 0; i < data.length; i += 4) {
                if (!data[i + 3]) continue;
                sampleColorCubeInto(cube, data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255, rgb);
                data[i] = rgb[0] * 255;
                data[i + 1] = rgb[1] * 255;
                data[i + 2] = rgb[2] * 255;
            }
            ctx.putImageData(pixels, left, 0);
        },
        dispose() {
            canvas.width = canvas.height = 0;
        },
    };
}

export function createColorRenderer(options: { forExport?: boolean; forceSoftware?: boolean } = {}): ColorRenderer {
    const { forExport = false, forceSoftware = false } = options;
    return (!forceSoftware && createWebGlRenderer(forExport)) || createCanvasRenderer(forExport);
}

export function renderColorImage(source: ColorSource, crop: ColorCrop, cube: ColorCube, mimeType: string, quality: number, maxEdge?: number): Promise<Blob> {
    let renderer: ColorRenderer;
    try {
        renderer = createColorRenderer({ forExport: true });
        try {
            renderer.draw(source, crop, cube, { maxEdge });
        } catch (error) {
            if (renderer.backend !== "webgl2") throw error;
            renderer.dispose();
            renderer = createColorRenderer({ forExport: true, forceSoftware: true });
            renderer.draw(source, crop, cube, { maxEdge });
        }
    } catch (error) {
        renderer!?.dispose();
        return Promise.reject(error);
    }
    return new Promise((resolve, reject) => {
        renderer.canvas.toBlob(
            (blob) => {
                renderer.dispose();
                if (!blob || blob.type !== mimeType) reject(new Error("当前浏览器无法导出所选图片格式"));
                else resolve(blob);
            },
            mimeType,
            quality,
        );
    });
}
