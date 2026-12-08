#!/usr/bin/env bun

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, mkdir, open, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

const CLIPS = ["idle", "working_loop", "sleep_loop", "think", "wave", "wipe_sweat", "lie_down"];
const LOOP_CLIPS = new Set(["idle", "working_loop", "sleep_loop"]);
const TARGET = { width: 480, height: 432 };
const POSTER = { width: 320, height: 288 };
const runId = new Date().toISOString().replaceAll(/[-:.]/g, "");

function optionsFrom(argv) {
    const values = {};
    const allowed = new Set(["repo", "input", "output", "qa", "ffmpeg", "ffprobe"]);
    for (let index = 0; index < argv.length; index += 1) {
        const flag = argv[index];
        if (flag === "--help") return { help: true };
        const name = flag.replace(/^--/, "");
        if (!flag.startsWith("--") || !allowed.has(name) || !argv[index + 1] || argv[index + 1].startsWith("--")) {
            throw new Error(`Unknown or incomplete argument: ${flag}`);
        }
        values[name] = argv[++index];
    }
    if (!values.input) throw new Error("Missing required argument: --input DIR");
    const repo = path.resolve(values.repo ?? process.cwd());
    return {
        repo,
        input: path.resolve(repo, values.input),
        output: path.resolve(repo, values.output ?? `.local/tmp/skills-owl-media/assets-${runId}`),
        qa: path.resolve(repo, values.qa ?? `.local/cache/agent-owl-assets/${runId}`),
        ffmpeg: values.ffmpeg ?? "ffmpeg",
        ffprobe: values.ffprobe ?? "ffprobe",
    };
}

async function capture(command, args, input) {
    const child = spawn(command, args, { stdio: [input ? "pipe" : "ignore", "pipe", "pipe"] });
    const output = [];
    const errors = [];
    child.stdout.on("data", (chunk) => output.push(chunk));
    child.stderr.on("data", (chunk) => errors.push(chunk));
    const exit = new Promise((resolve, reject) => {
        child.on("error", reject);
        child.on("close", resolve);
    });
    if (input) child.stdin.end(input);
    const code = await exit;
    if (code !== 0) throw new Error(`${command} exited ${code}: ${Buffer.concat(errors).toString().trim()}`);
    return Buffer.concat(output);
}

async function probe(file, ffprobe) {
    const raw = await capture(ffprobe, [
        "-v", "error", "-show_entries",
        "stream=codec_type,codec_name,width,height,pix_fmt,sample_aspect_ratio,duration,nb_frames,avg_frame_rate,r_frame_rate:format=duration",
        "-of", "json", file,
    ]);
    const data = JSON.parse(raw.toString());
    const videos = data.streams.filter((stream) => stream.codec_type === "video");
    if (videos.length !== 1) throw new Error(`${file}: expected exactly one video stream, got ${videos.length}`);
    const video = videos[0];
    const duration = Number(video.duration ?? data.format?.duration);
    if (!(video.width > 0 && video.height > 0 && duration > 0)) throw new Error(`${file}: invalid dimensions or duration`);
    return {
        width: video.width,
        height: video.height,
        duration,
        codec: video.codec_name,
        pixelFormat: video.pix_fmt,
        sampleAspectRatio: video.sample_aspect_ratio,
        averageFrameRate: video.avg_frame_rate,
        nominalFrameRate: video.r_frame_rate,
        declaredFrameCount: Number(video.nb_frames) || null,
        audioStreamCount: data.streams.filter((stream) => stream.codec_type === "audio").length,
    };
}

async function fileIdentity(file) {
    const digest = createHash("sha256");
    for await (const chunk of createReadStream(file)) digest.update(chunk);
    return { bytes: (await stat(file)).size, sha256: digest.digest("hex") };
}

function boundsForFrame(pixels, width, height, key) {
    let left = width;
    let top = height;
    let right = -1;
    let bottom = -1;
    let foregroundPixels = 0;
    // This is the existing keyer's alpha > 0 boundary, without allocating chroma tuples per pixel.
    for (let y = 0; y < height; y += 1) {
        let rowLeft = width;
        let rowRight = -1;
        for (let x = 0, offset = y * width * 4; x < width; x += 1, offset += 4) {
            const red = pixels[offset] - key[0];
            const green = pixels[offset + 1] - key[1];
            const blue = pixels[offset + 2] - key[2];
            const cb = -0.168736 * red - 0.331264 * green + 0.5 * blue;
            const cr = 0.5 * red - 0.418688 * green - 0.081312 * blue;
            if (cb * cb + cr * cr <= 48 * 48) continue;
            rowLeft = Math.min(rowLeft, x);
            rowRight = x;
            foregroundPixels += 1;
        }
        if (rowRight < 0) continue;
        left = Math.min(left, rowLeft);
        right = Math.max(right, rowRight);
        top = Math.min(top, y);
        bottom = y;
    }
    return right < 0 ? null : { left, top, right, bottom, foregroundPixels };
}

function includeBounds(union, bounds) {
    return union ? {
        left: Math.min(union.left, bounds.left),
        top: Math.min(union.top, bounds.top),
        right: Math.max(union.right, bounds.right),
        bottom: Math.max(union.bottom, bounds.bottom),
    } : { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom };
}

function edgeDifference(first, last, width, height, keyPixels) {
    const left = new Uint8ClampedArray(first);
    const right = new Uint8ClampedArray(last);
    if (!keyPixels(left, width, height) || !keyPixels(right, width, height)) throw new Error("Cannot key first/last frame for QA");
    let absoluteDifference = 0;
    let foregroundDifference = 0;
    let foregroundPixels = 0;
    for (let offset = 0; offset < left.length; offset += 4) {
        const visible = left[offset + 3] > 0 || right[offset + 3] > 0;
        if (visible) foregroundPixels += 1;
        for (let channel = 0; channel < 4; channel += 1) {
            const difference = Math.abs(left[offset + channel] - right[offset + channel]);
            absoluteDifference += difference;
            if (visible) foregroundDifference += difference;
        }
    }
    return {
        scale: "0..255 RGBA channel values after the production chroma key",
        meanAbsoluteDifference: absoluteDifference / left.length,
        foregroundMeanAbsoluteDifference: foregroundDifference / Math.max(1, foregroundPixels * 4),
        foregroundUnionPixels: foregroundPixels,
    };
}

async function scanVideo(file, metadata, tools, chroma) {
    const { width, height } = metadata;
    const frameBytes = width * height * 4;
    const frame = Buffer.allocUnsafe(frameBytes);
    const child = spawn(tools.ffmpeg, [
        "-v", "error", "-nostdin", "-i", file, "-map", "0:v:0", "-an", "-sn", "-dn",
        "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1",
    ], { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-16000); });
    let spawnError;
    const exit = new Promise((resolve) => {
        child.on("error", (error) => { spawnError = error; });
        child.on("close", resolve);
    });
    const frameBounds = [];
    let filled = 0;
    let union = null;
    let first;
    let last;
    let touchesSourceEdge = false;
    try {
        for await (const chunk of child.stdout) {
            let offset = 0;
            while (offset < chunk.length) {
                const count = Math.min(frameBytes - filled, chunk.length - offset);
                chunk.copy(frame, filled, offset, offset + count);
                filled += count;
                offset += count;
                if (filled !== frameBytes) continue;
                const pixels = new Uint8ClampedArray(frame.buffer, frame.byteOffset, frameBytes);
                const key = chroma.sampleAgentAvatarKeyColor(pixels, width, height);
                if (!key) throw new Error(`${file}: frame ${frameBounds.length} has no green corner key`);
                const bounds = boundsForFrame(pixels, width, height, key);
                if (!bounds) throw new Error(`${file}: frame ${frameBounds.length} has no visible foreground`);
                union = includeBounds(union, bounds);
                touchesSourceEdge ||= bounds.left === 0 || bounds.top === 0 || bounds.right === width - 1 || bounds.bottom === height - 1;
                frameBounds.push({ frame: frameBounds.length, keyColor: [...key], ...bounds });
                first ??= Buffer.from(frame);
                last = Buffer.from(frame);
                filled = 0;
            }
        }
    } catch (error) {
        child.kill("SIGTERM");
        await exit;
        throw error;
    }
    const code = await exit;
    if (spawnError) throw spawnError;
    if (code !== 0) throw new Error(`${file}: decode exited ${code}: ${stderr.trim()}`);
    if (filled || !first || !last) throw new Error(`${file}: incomplete or missing decoded frames`);
    return {
        frameCount: frameBounds.length,
        keyColor: [...frameBounds[0].keyColor],
        bounds: union,
        touchesSourceEdge,
        firstFrameSha256: createHash("sha256").update(first).digest("hex"),
        lastFrameSha256: createHash("sha256").update(last).digest("hex"),
        firstLastDifference: edgeDifference(first, last, width, height, chroma.keyAgentAvatarPixels),
        frameBounds,
    };
}

function commonCrop(bounds, width, height) {
    const padding = Math.max(16, Math.ceil(Math.max(bounds.right - bounds.left + 1, bounds.bottom - bounds.top + 1) * 0.06));
    const left = Math.max(0, Math.floor((bounds.left - padding) / 2) * 2);
    const top = Math.max(0, Math.floor((bounds.top - padding) / 2) * 2);
    const right = Math.min(width - width % 2, Math.ceil((bounds.right + 1 + padding) / 2) * 2);
    const bottom = Math.min(height - height % 2, Math.ceil((bounds.bottom + 1 + padding) / 2) * 2);
    return { x: left, y: top, width: right - left, height: bottom - top, paddingSourcePixels: padding };
}

async function mp4Atoms(file) {
    const handle = await open(file, "r");
    const size = (await handle.stat()).size;
    const atoms = [];
    try {
        for (let offset = 0; offset + 8 <= size;) {
            const header = Buffer.alloc(16);
            const read = await handle.read(header, 0, Math.min(16, size - offset), offset);
            if (read.bytesRead < 8) throw new Error(`${file}: incomplete MP4 atom`);
            const length32 = header.readUInt32BE(0);
            const length = length32 === 1 ? Number(header.readBigUInt64BE(8)) : length32 || size - offset;
            if (length < 8 || offset + length > size) throw new Error(`${file}: invalid MP4 atom length`);
            atoms.push({ type: header.toString("ascii", 4, 8), offset, bytes: length });
            offset += length;
        }
    } finally {
        await handle.close();
    }
    const moov = atoms.find((atom) => atom.type === "moov");
    const mdat = atoms.find((atom) => atom.type === "mdat");
    if (!moov || !mdat || moov.offset > mdat.offset) throw new Error(`${file}: MP4 is not faststart`);
    return atoms;
}

async function contactSheets(staging, qa, outputs, tools, chroma) {
    const cell = { width: 240, height: 216, gap: 8 };
    const width = cell.width * 4 + cell.gap * 5;
    const height = cell.height * CLIPS.length + cell.gap * (CLIPS.length + 1);
    const sheets = { light: Buffer.alloc(width * height * 4, 255), dark: Buffer.alloc(width * height * 4, 255) };
    const rows = [];
    for (let row = 0; row < CLIPS.length; row += 1) {
        const name = CLIPS[row];
        const last = outputs[name].frameCount - 1;
        const frames = [0, Math.round(last / 3), Math.round(last * 2 / 3), last];
        const raw = await capture(tools.ffmpeg, [
            "-v", "error", "-nostdin", "-i", path.join(staging, `${name}.mp4`),
            "-vf", `select='${frames.map((frame) => `eq(n,${frame})`).join("+")}',scale=${cell.width}:${cell.height}:flags=area`,
            "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1",
        ]);
        const frameBytes = cell.width * cell.height * 4;
        if (raw.length !== frameBytes * 4) throw new Error(`${name}: contact sheet did not extract four keyframes`);
        for (let column = 0; column < 4; column += 1) {
            const pixels = new Uint8ClampedArray(raw.buffer, raw.byteOffset + column * frameBytes, frameBytes);
            if (!chroma.keyAgentAvatarPixels(pixels, cell.width, cell.height)) throw new Error(`${name}: contact sheet frame has no green key`);
            for (let y = 0; y < cell.height; y += 1) {
                for (let x = 0; x < cell.width; x += 1) {
                    const source = (y * cell.width + x) * 4;
                    const destination = (((row * (cell.height + cell.gap) + cell.gap + y) * width) + column * (cell.width + cell.gap) + cell.gap + x) * 4;
                    const alpha = pixels[source + 3] / 255;
                    const square = (Math.floor(x / 12) + Math.floor(y / 12)) % 2;
                    for (const [theme, sheet] of Object.entries(sheets)) {
                        const background = theme === "light" ? (square ? 230 : 250) : (square ? 35 : 52);
                        for (let channel = 0; channel < 3; channel += 1) sheet[destination + channel] = Math.round(pixels[source + channel] * alpha + background * (1 - alpha));
                    }
                }
            }
        }
        rows.push({ row: row + 1, clip: name, frameIndices: frames });
    }
    for (const [theme, sheet] of Object.entries(sheets)) {
        await capture(tools.ffmpeg, [
            "-v", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "rgba", "-s:v", `${width}x${height}`,
            "-i", "pipe:0", "-frames:v", "1", "-c:v", "png", path.join(qa, `contact-sheet-${theme}.png`),
        ], sheet);
    }
    return { width, height, files: ["contact-sheet-light.png", "contact-sheet-dark.png"], rows, columns: "first, one-third, two-thirds, last decoded frame" };
}

async function main() {
    const tools = optionsFrom(process.argv.slice(2));
    if (tools.help) {
        console.log("bun scripts/build-agent-owl-assets.mjs --input DIR [--repo DIR] [--output DIR] [--qa DIR] [--ffmpeg PATH] [--ffprobe PATH]\nRequires Bun, ffmpeg, ffprobe, existing python3 with Pillow WebP support, and all seven real Flow MP4s. Output must be a new directory under .local/tmp; public publication is a separate reviewed step.");
        return;
    }
    if (typeof Bun === "undefined") throw new Error("Run this script with Bun so it can import the production TypeScript chroma key");
    const temporaryRoot = path.join(tools.repo, ".local/tmp") + path.sep;
    if (!tools.output.startsWith(temporaryRoot)) throw new Error("Output must be a staging directory under this repository's .local/tmp");
    const missing = [];
    for (const name of CLIPS) {
        try { await access(path.join(tools.input, `${name}.mp4`)); }
        catch { missing.push(`${name}.mp4`); }
    }
    if (missing.length) throw new Error(`Missing Flow inputs in ${tools.input}: ${missing.join(", ")}. Nothing was written.`);
    try { await access(tools.output); throw new Error(`Output already exists: ${tools.output}`); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    await capture("python3", [
        "-c", "from PIL import features\nif not features.check('webp'):\n    raise SystemExit('Pillow WebP support is required for the avatar poster')\n",
    ]);

    const chroma = await import(pathToFileURL(path.join(tools.repo, "web/src/lib/canvas/agent-avatar-chroma-key.ts")).href);
    const sources = {};
    let union = null;
    let dimensions;
    for (const name of CLIPS) {
        const file = path.join(tools.input, `${name}.mp4`);
        const metadata = await probe(file, tools.ffprobe);
        dimensions ??= { width: metadata.width, height: metadata.height };
        if (metadata.width !== dimensions.width || metadata.height !== dimensions.height) throw new Error(`${file}: all source videos must have identical pixel dimensions for one shared crop`);
        console.log(`Scanning all source frames: ${name}`);
        const scan = await scanVideo(file, metadata, tools, chroma);
        if (scan.touchesSourceEdge) throw new Error(`${file}: foreground touches the source edge; a complete uncropped owl cannot be confirmed`);
        union = includeBounds(union, scan.bounds);
        sources[name] = { file, ...metadata, ...await fileIdentity(file), ...scan };
    }
    const crop = commonCrop(union, dimensions.width, dimensions.height);
    const staging = `${tools.output}.incomplete-${process.pid}`;
    await mkdir(path.dirname(staging), { recursive: true });
    await mkdir(staging);
    const outputs = {};
    for (const name of CLIPS) {
        console.log(`Encoding and checking: ${name}`);
        const file = path.join(staging, `${name}.mp4`);
        const padColor = `0x${sources[name].keyColor.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
        const filter = `crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}:exact=1,scale=${TARGET.width}:${TARGET.height}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,pad=${TARGET.width}:${TARGET.height}:(ow-iw)/2:(oh-ih)/2:color=${padColor},setsar=1`;
        await capture(tools.ffmpeg, [
            "-v", "error", "-nostdin", "-i", sources[name].file, "-map", "0:v:0", "-an", "-sn", "-dn", "-map_metadata", "-1",
            "-vf", filter, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
            "-fps_mode", "passthrough", "-movflags", "+faststart", file,
        ]);
        const metadata = await probe(file, tools.ffprobe);
        if (metadata.width !== TARGET.width || metadata.height !== TARGET.height || metadata.codec !== "h264" || metadata.audioStreamCount !== 0) throw new Error(`${file}: output format does not match the avatar contract`);
        const scan = await scanVideo(file, metadata, tools, chroma);
        if (scan.touchesSourceEdge) throw new Error(`${file}: output foreground reaches an edge`);
        if (scan.frameCount !== sources[name].frameCount) throw new Error(`${file}: frame count changed during encoding`);
        outputs[name] = { file: `${name}.mp4`, filter, padColor, ...metadata, ...await fileIdentity(file), ...scan, atoms: await mp4Atoms(file), expectedLoop: LOOP_CLIPS.has(name) };
    }
    const posterRaw = await capture(tools.ffmpeg, [
        "-v", "error", "-nostdin", "-i", path.join(staging, "idle.mp4"), "-frames:v", "1",
        "-vf", `scale=${POSTER.width}:${POSTER.height}:flags=lanczos`, "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1",
    ]);
    if (posterRaw.length !== POSTER.width * POSTER.height * 4) throw new Error("Poster raw frame has an unexpected size");
    const posterPixels = new Uint8ClampedArray(posterRaw.buffer, posterRaw.byteOffset, posterRaw.byteLength);
    if (!chroma.keyAgentAvatarPixels(posterPixels, POSTER.width, POSTER.height)) throw new Error("Poster has no valid green key");
    const posterFile = path.join(staging, "mascot-idle.webp");
    const encodedPoster = await capture("python3", [
        "-c", "import sys\nfrom PIL import Image\nwidth, height = map(int, sys.argv[1:])\nimage = Image.frombytes('RGBA', (width, height), sys.stdin.buffer.read())\nimage.save(sys.stdout.buffer, format='WEBP', lossless=True, method=6)\n",
        String(POSTER.width), String(POSTER.height),
    ], posterRaw);
    await writeFile(posterFile, encodedPoster);
    const decodedPoster = await capture("python3", [
        "-c", "import io, sys\nfrom PIL import Image\nwith Image.open(io.BytesIO(sys.stdin.buffer.read())) as image:\n    sys.stdout.buffer.write(image.convert('RGBA').tobytes())\n",
    ], encodedPoster);
    let transparentPixels = 0;
    let opaquePixels = 0;
    if (decodedPoster.length !== posterRaw.length) throw new Error("Decoded poster has an unexpected size");
    for (let offset = 0; offset < decodedPoster.length; offset += 4) {
        const alpha = decodedPoster[offset + 3];
        if (alpha !== posterRaw[offset + 3]) throw new Error("Lossless poster alpha differs from the keyed production pixels");
        // WebP may optimize invisible RGB; compare all color channels with a visible alpha.
        if (alpha > 0 && [0, 1, 2].some((channel) => decodedPoster[offset + channel] !== posterRaw[offset + channel])) throw new Error("Lossless poster visible color differs from the keyed production pixels");
        if (alpha === 0) transparentPixels += 1;
        if (alpha === 255) opaquePixels += 1;
    }
    if (!transparentPixels || !opaquePixels) throw new Error("Poster must contain both transparent background and opaque foreground");
    const manifest = { version: 1, ...TARGET, clips: Object.fromEntries(CLIPS.map((name) => [name, `${name}.mp4`])) };
    await writeFile(path.join(staging, "avatar.json"), JSON.stringify(manifest, null, 4) + "\n");
    const bounds = {
        sources: Object.fromEntries(CLIPS.map((name) => [name, sources[name].frameBounds])),
        outputs: Object.fromEntries(CLIPS.map((name) => [name, outputs[name].frameBounds])),
    };
    for (const record of [...Object.values(sources), ...Object.values(outputs)]) delete record.frameBounds;
    await mkdir(tools.qa, { recursive: true });
    const contactSheet = await contactSheets(staging, tools.qa, outputs, tools, chroma);
    const report = {
        version: 1, runId, createdAt: new Date().toISOString(), input: tools.input, output: tools.output,
        productionChromaKey: "web/src/lib/canvas/agent-avatar-chroma-key.ts",
        productionChromaKeySha256: (await fileIdentity(path.join(tools.repo, "web/src/lib/canvas/agent-avatar-chroma-key.ts"))).sha256,
        boundary: "All decoded frames; foreground is production chroma-key alpha > 0 (YCbCr distance > 48)",
        sourceDimensions: dimensions, commonForegroundBounds: union, crop, target: TARGET,
        sources, outputs,
        poster: { file: "mascot-idle.webp", ...POSTER, ...await fileIdentity(posterFile), transparentPixels, opaquePixels, losslessVisiblePixelsVerified: true },
        contactSheet,
    };
    await writeFile(path.join(tools.qa, "frame-bounds.json"), JSON.stringify(bounds) + "\n");
    await rename(staging, tools.output);
    await writeFile(path.join(tools.qa, "report.json"), JSON.stringify(report, null, 2) + "\n");
    // Read back the complete manifest only after the staging directory was atomically finalized.
    const readback = JSON.parse(await readFile(path.join(tools.output, "avatar.json"), "utf8"));
    if (Object.keys(readback.clips).length !== CLIPS.length) throw new Error("Manifest read-back failed");
    console.log(JSON.stringify({ status: "validated_staging_complete", output: tools.output, qa: tools.qa, clips: CLIPS.length, crop, publicWritten: false }, null, 2));
}

main().catch((error) => {
    console.error(`Owl asset build failed: ${error.message}`);
    process.exitCode = 1;
});
