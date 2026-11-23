import { useEffect, useRef, useState } from "react";
import { Button, Checkbox } from "antd";
import { Mic, Square, Upload } from "lucide-react";
import { inspectAudioBlob, audioError, audioTime } from "./audio-media";
import { validateVoiceSample } from "./audio-model";

export type VoiceSample = { file: File; url: string; durationMs: number; waveform: number[] };
export function AudioRecorder({
    sample,
    onChange,
    onAsset,
    onBusyChange,
    requireThreeSeconds = true,
}: {
    sample: VoiceSample | null;
    onChange: (sample: VoiceSample | null) => void;
    onAsset?: () => void;
    onBusyChange?: (busy: boolean) => void;
    requireThreeSeconds?: boolean;
}) {
    const [tab, setTab] = useState<"upload" | "record">("upload");
    const [recording, setRecording] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [denoise, setDenoise] = useState(true);
    const input = useRef<HTMLInputElement>(null);
    const recorder = useRef<MediaRecorder | null>(null);
    const stream = useRef<MediaStream | null>(null);
    const context = useRef<AudioContext | null>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const frame = useRef(0);
    const mounted = useRef(true);
    const requesting = useRef(false);
    const [requestingMic, setRequestingMic] = useState(false);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    useEffect(() => {
        onBusyChange?.(recording || requestingMic || busy);
    }, [recording, requestingMic, busy, onBusyChange]);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
            stream.current?.getTracks().forEach((track) => track.stop());
            if (context.current?.state !== "closed") void context.current?.close();
            cancelAnimationFrame(frame.current);
        };
    }, []);
    useEffect(() => {
        if (!recording) return;
        const timer = window.setInterval(() => setElapsed((value) => value + 100), 100);
        return () => window.clearInterval(timer);
    }, [recording]);
    useEffect(
        () => () => {
            if (sample?.url.startsWith("blob:")) URL.revokeObjectURL(sample.url);
        },
        [sample],
    );
    const accept = async (file: File) => {
        setError("");
        setBusy(true);
        try {
            if (!file.type.startsWith("audio/") || file.size > 20 * 1024 * 1024 || !file.size) throw new Error("请选择不超过 20 MB 的音频文件。");
            const info = await inspectAudioBlob(file);
            const failure = requireThreeSeconds ? validateVoiceSample({ bytes: file.size, mimeType: file.type, durationMs: info.durationMs }) : "";
            if (failure) throw new Error(failure);
            if (mounted.current) onChangeRef.current({ file, url: URL.createObjectURL(file), ...info });
        } catch (cause) {
            if (mounted.current) setError(audioError(cause));
        } finally {
            if (mounted.current) setBusy(false);
        }
    };
    const start = async () => {
        if (requesting.current || recorder.current?.state === "recording") return;
        requesting.current = true;
        setRequestingMic(true);
        setError("");
        let ownedStream: MediaStream | null = null;
        try {
            if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("当前浏览器无法录音，请使用 HTTPS/localhost 下的新版浏览器，或上传音频。");
            ownedStream = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: denoise, echoCancellation: true } });
            stream.current = ownedStream;
            if (!mounted.current) {
                ownedStream.getTracks().forEach((track) => track.stop());
                return;
            }
            const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((value) => MediaRecorder.isTypeSupported(value));
            const recordingStream = ownedStream;
            const media = new MediaRecorder(recordingStream, mimeType ? { mimeType } : undefined);
            recorder.current = media;
            const chunks: BlobPart[] = [];
            let bytes = 0;
            media.ondataavailable = (event) => {
                if (event.data.size) {
                    bytes += event.data.size;
                    chunks.push(event.data);
                    if (bytes >= 20 * 1024 * 1024 && media.state === "recording") media.stop();
                }
            };
            media.onerror = () => {
                if (mounted.current) setError("录音中断，请重新录制。");
                if (media.state !== "inactive") media.stop();
            };
            media.onstop = () => {
                recordingStream.getTracks().forEach((track) => track.stop());
                cancelAnimationFrame(frame.current);
                if (context.current?.state !== "closed") void context.current?.close();
                context.current = null;
                if (!mounted.current) return;
                setRecording(false);
                void accept(new File(chunks, `录音-${Date.now()}.${media.mimeType.includes("mp4") ? "m4a" : "webm"}`, { type: media.mimeType || "audio/webm" }));
            };
            context.current = new AudioContext();
            const analyser = context.current.createAnalyser();
            analyser.fftSize = 256;
            context.current.createMediaStreamSource(stream.current).connect(analyser);
            const samples = new Uint8Array(analyser.frequencyBinCount);
            const draw = () => {
                const element = canvas.current,
                    paint = element?.getContext("2d");
                if (element && paint) {
                    analyser.getByteTimeDomainData(samples);
                    paint.clearRect(0, 0, element.width, element.height);
                    paint.strokeStyle = getComputedStyle(element).color;
                    paint.lineWidth = 2;
                    paint.beginPath();
                    samples.forEach((value, index) => {
                        const x = (index / samples.length) * element.width,
                            y = (value / 255) * element.height;
                        if (index) paint.lineTo(x, y);
                        else paint.moveTo(x, y);
                    });
                    paint.stroke();
                }
                frame.current = requestAnimationFrame(draw);
            };
            setElapsed(0);
            setRecording(true);
            media.start(250);
            frame.current = requestAnimationFrame(draw);
        } catch (cause) {
            ownedStream?.getTracks().forEach((track) => track.stop());
            if (context.current?.state !== "closed") void context.current?.close();
            context.current = null;
            if (mounted.current) setError(audioError(cause));
        } finally {
            requesting.current = false;
            if (mounted.current) setRequestingMic(false);
        }
    };
    return (
        <section className="audio-sample">
            <div className="audio-tabs" role="group" aria-label="音频来源">
                <Button aria-pressed={tab === "upload"} onClick={() => setTab("upload")} disabled={recording || requestingMic}>
                    上传音频
                </Button>
                <Button aria-pressed={tab === "record"} disabled={requestingMic} onClick={() => setTab("record")}>
                    录制声音
                </Button>
                {onAsset ? (
                    <Button onClick={onAsset} disabled={recording || requestingMic}>
                        资产库选择
                    </Button>
                ) : null}
            </div>
            <input
                ref={input}
                type="file"
                accept="audio/*"
                hidden
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void accept(file);
                    event.target.value = "";
                }}
            />
            {tab === "upload" ? (
                <div
                    className="audio-upload"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                        event.preventDefault();
                        const file = event.dataTransfer.files[0];
                        if (file) void accept(file);
                    }}
                >
                    <Upload size={24} aria-hidden />
                    <Button onClick={() => input.current?.click()} loading={busy}>
                        {sample ? "替换音频" : "选择音频文件"}
                    </Button>
                    <p>拖入 WAV / MP3 / M4A / OGG{requireThreeSeconds ? "，至少 3 秒" : ""}，最大 20 MB</p>
                </div>
            ) : (
                <div className="audio-upload">
                    <canvas ref={canvas} width={480} height={68} aria-label="实时录音波形" />
                    <span role="status">{recording ? `正在录音 ${audioTime(elapsed)}` : "录制清晰、单人、无背景音乐的人声"}</span>
                    <Checkbox checked={denoise} disabled={recording || requestingMic} onChange={(event) => setDenoise(event.target.checked)}>
                        录音时减少背景噪声
                    </Checkbox>
                    <Button loading={requestingMic} disabled={requestingMic} icon={recording ? <Square size={15} /> : <Mic size={15} />} onClick={() => (recording ? recorder.current?.stop() : void start())}>
                        {recording ? "停止录音" : requestingMic ? "正在申请麦克风…" : "开始录音"}
                    </Button>
                </div>
            )}
            {sample ? (
                <div className="audio-sample-preview">
                    <div className="audio-waveform" aria-label="样本波形">
                        {sample.waveform.map((value, index) => (
                            <i key={index} style={{ height: `${Math.max(4, value * 100)}%` }} />
                        ))}
                    </div>
                    <div className="audio-row">
                        <span>{sample.file.name}</span>
                        <small>
                            {audioTime(sample.durationMs)} · {(sample.file.size / 1024 / 1024).toFixed(2)} MB
                        </small>
                        <Button size="small" onClick={() => onChange(null)} disabled={recording}>
                            移除
                        </Button>
                    </div>
                    <audio controls preload="metadata" src={sample.url} />
                </div>
            ) : null}
            {error ? (
                <p role="alert" className="audio-error">
                    {error}
                </p>
            ) : null}
        </section>
    );
}
