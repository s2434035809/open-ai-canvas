/**
 * Pure ESM Browser & Node/Bun WebAssembly adapter for `@visioncortex/vtracer` (`vtracer_wasm_bg.wasm`).
 * Exposes VisionCortex's Rust spline raster-to-vector engine without Node `fs` runtime dependencies in browser builds.
 */

export interface VTracerOptions {
    preset?: "bw" | "poster" | "photo";
    clustering?: "color-cluster" | "bw" | "watershed";
    hierarchical?: "stacked" | "cutout";
    mode?: "pixel" | "polygon" | "spline";
    filterSpeckle?: number;
    colorPrecision?: number;
    layerDifference?: number;
    cornerThreshold?: number;
    lengthThreshold?: number;
    maxIterations?: number;
    spliceThreshold?: number;
    simplify?: number;
    pathPrecision?: number;
    palette?: string[];
    maxColors?: number;
    optimize?: number;
    binaryThreshold?: number;
    adaptive?: boolean;
    adaptiveWindow?: number;
    adaptiveT?: number;
    watershedDetail?: number;
}

type WasmExports = {
    memory: WebAssembly.Memory;
    __wbindgen_malloc: (len: number, align: number) => number;
    __wbindgen_realloc: (ptr: number, oldLen: number, newLen: number, align: number) => number;
    __wbindgen_free: (ptr: number, len: number, align: number) => void;
    __wbindgen_exn_store: (idx: number) => void;
    __externref_table_alloc: () => number;
    __externref_table_dealloc: (idx: number) => void;
    __wbindgen_externrefs: WebAssembly.Table;
    __wbindgen_start: () => void;
    vectorize_rgba: (ptr: number, len: number, width: number, height: number, options: unknown) => [number, number, number, number];
};

type VTracerInstance = {
    vectorizeRgba: (rgba: Uint8Array, width: number, height: number, options?: VTracerOptions) => string;
};

let wasmReadyPromise: Promise<VTracerInstance> | null = null;

async function instantiateVTracerWasm(): Promise<VTracerInstance> {
    let wasm!: WasmExports;
    let cachedDataViewMemory0: DataView | null = null;
    let cachedUint8ArrayMemory0: Uint8Array | null = null;
    let WASM_VECTOR_LEN = 0;

    const textDecoder = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true });
    const textEncoder = new TextEncoder();

    const getDataViewMemory0 = () => {
        if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer !== wasm.memory.buffer) {
            cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
        }
        return cachedDataViewMemory0;
    };

    const getUint8ArrayMemory0 = () => {
        if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.buffer !== wasm.memory.buffer || cachedUint8ArrayMemory0.byteLength === 0) {
            cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
        }
        return cachedUint8ArrayMemory0;
    };

    const isLikeNone = (x: unknown) => x === undefined || x === null;
    const getStringFromWasm0 = (ptr: number, len: number) => textDecoder.decode(getUint8ArrayMemory0().subarray(ptr >>> 0, (ptr >>> 0) + len));
    const getArrayU8FromWasm0 = (ptr: number, len: number) => getUint8ArrayMemory0().subarray(ptr >>> 0, (ptr >>> 0) + len);

    const passArray8ToWasm0 = (arg: Uint8Array, malloc: WasmExports["__wbindgen_malloc"]) => {
        const ptr = malloc(arg.length, 1) >>> 0;
        getUint8ArrayMemory0().set(arg, ptr);
        WASM_VECTOR_LEN = arg.length;
        return ptr;
    };

    const passStringToWasm0 = (arg: string, malloc: WasmExports["__wbindgen_malloc"], realloc?: WasmExports["__wbindgen_realloc"]) => {
        if (!realloc) {
            const buf = textEncoder.encode(arg);
            const ptr = malloc(buf.length, 1) >>> 0;
            getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
            WASM_VECTOR_LEN = buf.length;
            return ptr;
        }
        let len = arg.length;
        let ptr = malloc(len, 1) >>> 0;
        const mem = getUint8ArrayMemory0();
        let offset = 0;
        for (; offset < len; offset++) {
            const code = arg.charCodeAt(offset);
            if (code > 0x7f) break;
            mem[ptr + offset] = code;
        }
        if (offset !== len) {
            const rest = offset !== 0 ? arg.slice(offset) : arg;
            ptr = realloc(ptr, len, (len = offset + rest.length * 3), 1) >>> 0;
            const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
            const ret = textEncoder.encodeInto(rest, view);
            offset += ret.written;
            ptr = realloc(ptr, len, offset, 1) >>> 0;
        }
        WASM_VECTOR_LEN = offset;
        return ptr;
    };

    const addToExternrefTable0 = (obj: unknown) => {
        const idx = wasm.__externref_table_alloc();
        wasm.__wbindgen_externrefs.set(idx, obj);
        return idx;
    };

    const takeFromExternrefTable0 = (idx: number) => {
        const value = wasm.__wbindgen_externrefs.get(idx);
        wasm.__externref_table_dealloc(idx);
        return value;
    };

    function debugString(val: unknown): string {
        if (val == null || typeof val === "number" || typeof val === "boolean") return `${val}`;
        if (typeof val === "string") return `"${val}"`;
        if (typeof val === "function") return val.name ? `Function(${val.name})` : "Function";
        if (Array.isArray(val)) return `[${val.map(debugString).join(", ")}]`;
        if (val instanceof Error) return `${val.name}: ${val.message}`;
        try {
            return JSON.stringify(val);
        } catch {
            return String(val);
        }
    }

    function handleError<A extends unknown[], R>(fn: (...args: A) => R, args: IArguments) {
        try {
            return fn.apply(undefined, Array.from(args) as A);
        } catch (e) {
            const idx = addToExternrefTable0(e);
            wasm.__wbindgen_exn_store(idx);
        }
    }

    const import0: Record<string, unknown> = {
        __wbg_Error_92b29b0548f8b746: (arg0: number, arg1: number) => Error(getStringFromWasm0(arg0, arg1)),
        __wbg_Number_9a4e0ecb0fa16705: (arg0: unknown) => Number(arg0),
        __wbg_String_8564e559799eccda: (arg0: number, arg1: unknown) => {
            const ptr1 = passStringToWasm0(String(arg1), wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            getDataViewMemory0().setInt32(arg0 + 4, WASM_VECTOR_LEN, true);
            getDataViewMemory0().setInt32(arg0, ptr1, true);
        },
        __wbg___wbindgen_bigint_get_as_i64_d968e41184ae354f: (arg0: number, arg1: unknown) => {
            const ret = typeof arg1 === "bigint" ? arg1 : undefined;
            getDataViewMemory0().setBigInt64(arg0 + 8, isLikeNone(ret) ? BigInt(0) : (ret as bigint), true);
            getDataViewMemory0().setInt32(arg0, !isLikeNone(ret) ? 1 : 0, true);
        },
        __wbg___wbindgen_boolean_get_fa956cfa2d1bd751: (arg0: unknown) => (typeof arg0 === "boolean" ? (arg0 ? 1 : 0) : 0xffffff),
        __wbg___wbindgen_debug_string_c25d447a39f5578f: (arg0: number, arg1: unknown) => {
            const ptr1 = passStringToWasm0(debugString(arg1), wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            getDataViewMemory0().setInt32(arg0 + 4, WASM_VECTOR_LEN, true);
            getDataViewMemory0().setInt32(arg0, ptr1, true);
        },
        __wbg___wbindgen_in_aca499c5de7ff5e5: (arg0: PropertyKey, arg1: object) => arg0 in arg1,
        __wbg___wbindgen_is_bigint_2f76dc55065b4273: (arg0: unknown) => typeof arg0 === "bigint",
        __wbg___wbindgen_is_function_1ff95bcc5517c252: (arg0: unknown) => typeof arg0 === "function",
        __wbg___wbindgen_is_null_ea9085d691f535d3: (arg0: unknown) => arg0 === null,
        __wbg___wbindgen_is_object_a27215656b807791: (arg0: unknown) => typeof arg0 === "object" && arg0 !== null,
        __wbg___wbindgen_is_undefined_c05833b95a3cf397: (arg0: unknown) => arg0 === undefined,
        __wbg___wbindgen_jsval_eq_e659fcf7b0e32763: (arg0: unknown, arg1: unknown) => arg0 === arg1,
        __wbg___wbindgen_jsval_loose_eq_db4c3b15f63fc170: (arg0: unknown, arg1: unknown) => arg0 == arg1,
        __wbg___wbindgen_number_get_394265ed1e1b84ee: (arg0: number, arg1: unknown) => {
            const ret = typeof arg1 === "number" ? arg1 : undefined;
            getDataViewMemory0().setFloat64(arg0 + 8, isLikeNone(ret) ? 0 : (ret as number), true);
            getDataViewMemory0().setInt32(arg0, !isLikeNone(ret) ? 1 : 0, true);
        },
        __wbg___wbindgen_string_get_b0ca35b86a603356: (arg0: number, arg1: unknown) => {
            const ret = typeof arg1 === "string" ? arg1 : undefined;
            const ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret as string, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            getDataViewMemory0().setInt32(arg0 + 4, WASM_VECTOR_LEN, true);
            getDataViewMemory0().setInt32(arg0, ptr1, true);
        },
        __wbg___wbindgen_throw_344f42d3211c4765: (arg0: number, arg1: number) => {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbg_call_8a2dd23819f8a60a: function () {
            return handleError((arg0: (...args: unknown[]) => unknown, arg1: unknown) => arg0.call(arg1), arguments);
        },
        __wbg_done_89b2b13e91a60321: (arg0: IteratorResult<unknown>) => arg0.done,
        __wbg_get_c7eb1f358a7654df: function () {
            return handleError((arg0: object, arg1: PropertyKey) => Reflect.get(arg0, arg1), arguments);
        },
        __wbg_get_unchecked_6e0ad6d2a41b06f6: (arg0: unknown[], arg1: number) => arg0[arg1 >>> 0],
        __wbg_get_with_ref_key_6412cf3094599694: (arg0: Record<PropertyKey, unknown>, arg1: PropertyKey) => arg0[arg1],
        __wbg_instanceof_ArrayBuffer_4480b9e0068a8adb: (arg0: unknown) => arg0 instanceof ArrayBuffer,
        __wbg_instanceof_Uint8Array_309b927aaf7a3fc7: (arg0: unknown) => arg0 instanceof Uint8Array,
        __wbg_isArray_0677c962b281d01a: (arg0: unknown) => Array.isArray(arg0),
        __wbg_isSafeInteger_04f36e4056f1b851: (arg0: unknown) => Number.isSafeInteger(arg0),
        __wbg_iterator_6f722e4a93058b71: () => Symbol.iterator,
        __wbg_length_1f0964f4a5e2c6d8: (arg0: ArrayLike<unknown>) => arg0.length,
        __wbg_length_370319915dc99107: (arg0: ArrayLike<unknown>) => arg0.length,
        __wbg_new_cd45aabdf6073e84: (arg0: number) => new Uint8Array(arg0),
        __wbg_next_6dbf2c0ac8cde20f: (arg0: { next: unknown }) => arg0.next,
        __wbg_next_71f2aa1cb3d1e37e: function () {
            return handleError((arg0: Iterator<unknown>) => arg0.next(), arguments);
        },
        __wbg_prototypesetcall_4770620bbe4688a0: (arg0: number, arg1: number, arg2: Uint8Array) => {
            arg2.set(getArrayU8FromWasm0(arg0, arg1));
        },
        __wbg_value_a5d5488a9589444a: (arg0: IteratorResult<unknown>) => arg0.value,
        __wbindgen_cast_0000000000000001: (arg0: number, arg1: number) => getStringFromWasm0(arg0, arg1),
        __wbindgen_cast_0000000000000002: (arg0: bigint | number) => BigInt.asUintN(64, BigInt(arg0)),
        __wbindgen_init_externref_table: () => {
            const table = wasm.__wbindgen_externrefs;
            const offset = table.grow(4);
            table.set(0, undefined);
            table.set(offset, undefined);
            table.set(offset + 1, null);
            table.set(offset + 2, true);
            table.set(offset + 3, false);
        },
    };

    const imports = { "./vtracer_wasm_bg.js": import0 };
    let bytes: ArrayBuffer;
    if (typeof window !== "undefined" && typeof fetch === "function") {
        const res = await fetch("/wasm/vtracer_wasm_bg.wasm");
        if (!res.ok) throw new Error(`VTracer WASM 加载失败 (${res.status})`);
        bytes = await res.arrayBuffer();
    } else {
        const fs = await import("node:fs/promises");
        const { fileURLToPath } = await import("node:url");
        const fileUrl = new URL("../../../../../public/wasm/vtracer_wasm_bg.wasm", import.meta.url);
        const buf = await fs.readFile(fileURLToPath(fileUrl));
        bytes = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    }

    const instantiated = await WebAssembly.instantiate(bytes, imports as WebAssembly.Imports);
    wasm = instantiated.instance.exports as unknown as WasmExports;
    wasm.__wbindgen_start();

    const vectorizeRgba = (rgba: Uint8Array, width: number, height: number, options: VTracerOptions = {}): string => {
        let outPtr = 0;
        let outLen = 0;
        const view = wasm.memory;
        void view;
        const dataPtr = passArray8ToWasm0(rgba, wasm.__wbindgen_malloc);
        try {
            const ret = wasm.vectorize_rgba(dataPtr, WASM_VECTOR_LEN, width, height, options);
            outPtr = ret[0] >>> 0;
            outLen = ret[1] >>> 0;
            if (ret[3]) {
                const err = takeFromExternrefTable0(ret[2]);
                outPtr = 0;
                outLen = 0;
                throw err instanceof Error ? err : new Error(String(err));
            }
            return getStringFromWasm0(outPtr, outLen);
        } finally {
            if (outPtr && outLen) wasm.__wbindgen_free(outPtr, outLen, 1);
        }
    };

    return { vectorizeRgba };
}

export async function vectorizeRgbaWithVTracer(
    rgba: Uint8Array,
    width: number,
    height: number,
    options: VTracerOptions = {},
): Promise<string> {
    if (!wasmReadyPromise) {
        wasmReadyPromise = instantiateVTracerWasm().catch((err) => {
            wasmReadyPromise = null;
            throw err;
        });
    }
    const mod = await wasmReadyPromise;
    return mod.vectorizeRgba(rgba, width, height, options);
}
