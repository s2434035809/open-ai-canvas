export type AudioMixRange = { start: number; duration: number; end: number };
export type BgmMixSettings = { volume: number; fadeIn: number; fadeOut: number; ducking: boolean };

export function audioMixTimeline(durations: number[], pausesMs: number[] = []): AudioMixRange[] {
    let cursor = 0;
    return durations.map((duration, index) => {
        if (!Number.isFinite(duration) || duration < 0) throw new Error("音频时长无效。");
        const range = { start: cursor, duration, end: cursor + duration };
        cursor = range.end + Math.max(0, pausesMs[index] || 0) / 1000;
        return range;
    });
}

export function bgmGainAt(time: number, duration: number, settings: BgmMixSettings, voiceRanges: Pick<AudioMixRange, "start" | "end">[] = []) {
    if (time < 0 || time >= duration) return 0;
    const fadeIn = settings.fadeIn > 0 ? Math.min(1, time / settings.fadeIn) : 1;
    const fadeOut = settings.fadeOut > 0 ? Math.min(1, (duration - time) / settings.fadeOut) : 1;
    const duck = settings.ducking && voiceRanges.some((range) => time >= range.start && time < range.end) ? 0.25 : 1;
    return Math.max(0, Math.min(1, settings.volume)) * fadeIn * fadeOut * duck;
}

/** Interleaved 16-bit PCM RIFF/WAVE. Samples are clamped instead of wrapping. */
export function encodeWav(channels: Float32Array[], sampleRate: number): ArrayBuffer {
    if (!channels.length || channels.length > 2 || !Number.isInteger(sampleRate) || sampleRate < 1 || !channels.every((channel) => channel.length === channels[0].length)) throw new Error("WAV 通道或采样率无效。");
    const frames = channels[0].length;
    const dataSize = frames * channels.length * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);
    const write = (offset: number, value: string) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));
    write(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    write(8, "WAVE");
    write(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels.length, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * channels.length * 2, true);
    view.setUint16(32, channels.length * 2, true);
    view.setUint16(34, 16, true);
    write(36, "data");
    view.setUint32(40, dataSize, true);
    for (let frame = 0; frame < frames; frame++)
        for (let channel = 0; channel < channels.length; channel++) {
            const value = Math.max(-1, Math.min(1, channels[channel][frame] || 0));
            view.setInt16(44 + (frame * channels.length + channel) * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
        }
    return buffer;
}

export type MixAudioInput = { blob: Blob; pauseMs: number; volume?: number };
export type MixBgmInput = BgmMixSettings & { blob: Blob };
export async function mixAudioToWav(segments: MixAudioInput[], bgm: MixBgmInput[] = [], signal?: AbortSignal) {
    if (!segments.length) throw new Error("请先生成至少一段台词。");
    if (typeof OfflineAudioContext === "undefined") throw new Error("当前浏览器不支持离线音频混音，请使用新版 Chrome、Safari 或 Edge。");
    const decode = new OfflineAudioContext(2, 1, 44100);
    const voices: AudioBuffer[] = [];
    for (const segment of segments) {
        signal?.throwIfAborted();
        voices.push(await decode.decodeAudioData(await segment.blob.arrayBuffer()));
    }
    const music: AudioBuffer[] = [];
    for (const track of bgm) {
        signal?.throwIfAborted();
        music.push(await decode.decodeAudioData(await track.blob.arrayBuffer()));
    }
    const timeline = audioMixTimeline(
        voices.map((buffer) => buffer.duration),
        segments.map((segment) => segment.pauseMs),
    );
    const duration = timeline.at(-1)!.end;
    if (duration > 60 * 60) throw new Error("单次浏览器混音最长 60 分钟，请按章节导出。");
    const context = new OfflineAudioContext(2, Math.max(1, Math.ceil(duration * 44100)), 44100);
    voices.forEach((buffer, index) => {
        const source = context.createBufferSource();
        source.buffer = buffer;
        const gain = context.createGain();
        gain.gain.value = Math.max(0, Math.min(2, segments[index].volume ?? 1));
        source.connect(gain).connect(context.destination);
        source.start(timeline[index].start);
    });
    music.forEach((buffer, index) => {
        const track = bgm[index];
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const gain = context.createGain();
        // A per-frame gain envelope makes fades and ducking part of the exported WAV.
        const curve = new Float32Array(Math.max(2, Math.ceil(duration * 100)));
        for (let point = 0; point < curve.length; point++) curve[point] = bgmGainAt((point / (curve.length - 1)) * duration, duration, track, timeline);
        gain.gain.setValueCurveAtTime(curve, 0, duration);
        source.connect(gain).connect(context.destination);
        source.start(0);
        source.stop(duration);
    });
    signal?.throwIfAborted();
    const rendered = await context.startRendering();
    signal?.throwIfAborted();
    return { blob: new Blob([encodeWav([rendered.getChannelData(0), rendered.getChannelData(1)], rendered.sampleRate)], { type: "audio/wav" }), durationMs: Math.round(duration * 1000), timeline };
}
