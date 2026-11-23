import { unzlibSync } from "fflate";

function binaryText(bytes: Uint8Array) {
    let result = "";
    for (let index = 0; index < bytes.length; index += 8192) result += String.fromCharCode(...bytes.subarray(index, index + 8192));
    return result;
}
function decodePDFString(input: string) {
    const value = input.replace(/\\([0-7]{1,3}|\r\n|\n|\r|.)/g, (_match, escaped: string) => {
        if (/^[0-7]+$/.test(escaped)) return String.fromCharCode(parseInt(escaped, 8));
        return ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "\n": "", "\r": "", "\r\n": "" } as Record<string, string>)[escaped] ?? escaped;
    });
    if (value.charCodeAt(0) === 254 && value.charCodeAt(1) === 255) {
        let text = "";
        for (let index = 2; index + 1 < value.length; index += 2) text += String.fromCharCode((value.charCodeAt(index) << 8) | value.charCodeAt(index + 1));
        return text;
    }
    return value;
}
/** Text-layer extraction only. Scans and unsupported encodings must be supplied as text, never invented. */
export function extractCraftPdfText(buffer: ArrayBuffer) {
    const bytes = new Uint8Array(buffer),
        raw = binaryText(bytes);
    if (!raw.startsWith("%PDF-")) throw new Error("文件不是有效的 PDF。");
    if (/\/Encrypt\b/.test(raw)) throw new Error("加密 PDF 无法在本机提取文本，请先解密或粘贴全文。");
    const streams: string[] = [],
        warnings: string[] = [];
    const pattern = /\bstream(?:\r\n|\n|\r)/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(raw))) {
        const start = pattern.lastIndex,
            end = raw.indexOf("endstream", start);
        if (end < 0) break;
        const objectStart = raw.lastIndexOf("obj", match.index),
            dictionary = raw.slice(objectStart, match.index);
        const length = /\/Length\s+(\d+)\b(?!\s+\d+\s+R\b)/.exec(dictionary);
        const declared = length ? Number(length[1]) : 0;
        let content = declared > 0 && start + declared <= end ? bytes.slice(start, start + declared) : bytes.slice(start, end);
        if (!declared) {
            if (content.at(-1) === 10) content = content.subarray(0, content.length - 1);
            if (content.at(-1) === 13) content = content.subarray(0, content.length - 1);
        }
        if (/\/FlateDecode\b/.test(dictionary)) {
            try {
                content = unzlibSync(content);
            } catch {
                warnings.push("部分压缩文本流无法读取");
                continue;
            }
        } else if (/\/Filter\b/.test(dictionary)) {
            if (!/\/Subtype\s*\/Image\b/.test(dictionary)) warnings.push("部分编码流需要手动补充正文");
            continue;
        }
        streams.push(binaryText(content));
        pattern.lastIndex = end + 9;
    }
    const mapping = new Map<string, string>();
    for (const stream of streams) {
        for (const block of stream.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
            for (const item of block[1].matchAll(/<([\da-f]+)>\s*<([\da-f]+)>/gi)) {
                const text =
                    item[2]
                        .match(/.{1,4}/g)
                        ?.map((code) => String.fromCharCode(parseInt(code, 16)))
                        .join("") || "";
                mapping.set(item[1].toUpperCase(), text);
            }
        for (const block of stream.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
            for (const item of block[1].matchAll(/<([\da-f]+)>\s*<([\da-f]+)>\s*<([\da-f]+)>/gi)) {
                const from = parseInt(item[1], 16),
                    to = parseInt(item[2], 16),
                    dest = parseInt(item[3], 16);
                if (to - from > 4096) {
                    warnings.push("大型字符映射需核对正文");
                    continue;
                }
                for (let code = from; code <= to; code++) mapping.set(code.toString(16).padStart(item[1].length, "0").toUpperCase(), String.fromCodePoint(dest + code - from));
            }
    }
    const decodeHex = (hex: string) => {
        const clean = hex.replace(/\s/g, "").toUpperCase();
        let output = "",
            pos = 0;
        const sizes = [...new Set([...mapping.keys()].map((key) => key.length))].sort((a, b) => b - a);
        while (pos < clean.length) {
            const size = sizes.find((size) => mapping.has(clean.slice(pos, pos + size)));
            if (size) {
                output += mapping.get(clean.slice(pos, pos + size));
                pos += size;
            } else {
                output += String.fromCharCode(parseInt(clean.slice(pos, pos + 2).padEnd(2, "0"), 16));
                pos += 2;
            }
        }
        return output;
    };
    const paragraphs: string[] = [];
    for (const stream of streams)
        for (const block of stream.matchAll(/BT\b([\s\S]*?)\bET/g)) {
            const values = block[1].matchAll(/\(((?:\\[\s\S]|[^\\()])*)\)|<([\da-f\s]+)>|(?:T\*|[\d.\-]+\s+[\d.\-]+\s+Td\b)/gi);
            let line = "";
            for (const value of values) {
                if (value[1] !== undefined) line += decodePDFString(value[1]);
                else if (value[2] !== undefined) line += decodeHex(value[2]);
                else line += "\n";
            }
            if (line.trim()) paragraphs.push(line.trim());
        }
    return { text: paragraphs.join("\n\n").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ""), warnings: [...new Set(warnings)] };
}
