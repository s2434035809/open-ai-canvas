/** Only explicit media commands submit a paid generation task alongside chat. */
export function artMediaGenerationIntent(prompt: string): "image" | "video" | null {
    const value = prompt.trim();
    if (/^(?:请|帮我|麻烦)?\s*(?:不要|别|不需要)/.test(value)) return null;
    if (/^(?:请问|如何|怎么|怎样|能否|是否|how\b|can\s+i\b)/i.test(value)) return null;
    const command = /生成|绘制|制作|创作|generate|draw|create/i.test(value) || /(?:^|请|帮我|给我|麻烦|再|重新)\s*画/.test(value);
    if (!command) return null;
    if (/视频|video/i.test(value)) return "video";
    if (/图片|图像|海报|插画|照片|image|picture|photo|poster/i.test(value) || /(?:生成|画|绘制)\s*(?:一|两|几|个|只|张|幅)/.test(value)) return "image";
    return null;
}
