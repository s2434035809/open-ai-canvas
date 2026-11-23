import { ArrowRight, CircleAlert } from "lucide-react";
import { Link } from "react-router";

import { useDesignCapabilities, type DesignCapabilityId } from "./capabilities";

import "./capability-banner.css";

const capabilityNames: Record<DesignCapabilityId, string> = {
    text: "文本模型",
    image: "图片模型",
    video: "视频模型",
    "video-upscale": "视频超分增强模型",
    audio: "音频模型",
    "image-tools-layer-decomposition": "专业图片分层渠道",
    "elevenlabs-sts": "音频变声渠道",
    "doubao-streaming-tts": "流式语音合成渠道",
    "voice-clone": "原生音色克隆渠道",
    "voice-design": "原生音色设计渠道",
    "voice-localize": "原生音色本地化渠道",
    runninghub: "RunningHub 工作流",
};

export function designCapabilityMessage(capability: DesignCapabilityId) {
    return `当前系统尚未配置${capabilityNames[capability]}。请联系管理员在模型渠道中配置后再试。`;
}

/** Honest empty-state guidance for a capability unavailable in this deployment. */
export function CapabilityBanner({ capability, children, compact = false, unavailable = false }: { capability: DesignCapabilityId; children?: React.ReactNode; compact?: boolean; unavailable?: boolean }) {
    const capabilities = useDesignCapabilities();
    if (!unavailable && capabilities.available[capability]) return null;
    return (
        <div className={`design-capability-banner${compact ? " is-compact" : ""}`} role="status">
            <CircleAlert size={16} aria-hidden />
            <span>{children || designCapabilityMessage(capability)}</span>
            <Link to="/admin/channels">
                查看配置 <ArrowRight size={13} aria-hidden />
            </Link>
        </div>
    );
}
