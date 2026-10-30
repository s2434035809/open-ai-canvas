import { describe, expect, test } from "bun:test";

import { keyAgentAvatarPixels, sampleAgentAvatarKeyColor } from "../src/lib/canvas/agent-avatar-chroma-key";

function pixels(colors: readonly (readonly [number, number, number])[], width: number) {
    return new Uint8ClampedArray(colors.flatMap(([red, green, blue]) => [red, green, blue, 255]));
}

const key = [0, 255, 0] as const;

describe("Agent 视频绿幕抠色", () => {
    test("从四角采样绿色背景，不把青蓝色前景当成键色", () => {
        const frame = pixels([key, key, key, key, key, [40, 95, 190], [0, 220, 200], key, key, key, key, key], 4);
        const sampled = sampleAgentAvatarKeyColor(frame, 4, 3);
        expect(sampled).not.toBeNull();
        expect(sampled?.[1]).toBeGreaterThan(240);
        expect(sampled?.[0]).toBeLessThan(60);
        expect(sampled?.[2]).toBeLessThan(60);
    });

    test("绿底透明，蓝发和白边保持不透明且不染成青绿", () => {
        const frame = pixels([key, key, key, key, key, [61, 97, 185], [237, 235, 246], key, key, key, key, key], 4);
        expect(keyAgentAvatarPixels(frame, 4, 3)).toBe(true);
        expect(Array.from(frame.slice(0, 4))).toEqual([0, 255, 0, 0]);
        expect(Array.from(frame.slice(16, 20))).toEqual([0, 255, 0, 0]);
        expect(Array.from(frame.slice(20, 24))).toEqual([61, 97, 185, 255]);
        expect(Array.from(frame.slice(24, 28))).toEqual([237, 235, 246, 255]);
    });

    test("绿色溢色会被压低，而不是让整个前景变透明", () => {
        const frame = pixels([key, key, key, key, key, [64, 156, 107], [20, 180, 90], key, key, key, key, key], 4);
        expect(keyAgentAvatarPixels(frame, 4, 3)).toBe(true);
        const spill = frame.slice(20, 24);
        expect(spill[3]).toBeGreaterThan(0);
        expect(spill[1]).toBeLessThan(156);
        expect(spill[1] - Math.max(spill[0], spill[2])).toBeLessThan(20);
        const edge = frame.slice(24, 28);
        expect(edge[3]).toBeGreaterThan(0);
        expect(edge[3]).toBeLessThan(255);
        expect(edge[1] - Math.max(edge[0], edge[2])).toBeLessThan(20);
    });

    test("四角不是绿幕时拒绝抠色，保留原始帧等待调用方回退", () => {
        const frame = pixels(
            [
                [220, 30, 40],
                [220, 30, 40],
                [220, 30, 40],
                [220, 30, 40],
                [220, 30, 40],
                [61, 97, 185],
                [237, 235, 246],
                [220, 30, 40],
                [220, 30, 40],
                [220, 30, 40],
                [220, 30, 40],
                [220, 30, 40],
            ],
            4,
        );
        const before = Array.from(frame);
        expect(keyAgentAvatarPixels(frame, 4, 3)).toBe(false);
        expect(Array.from(frame)).toEqual(before);
    });
});
