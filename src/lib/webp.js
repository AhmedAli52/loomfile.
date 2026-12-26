// Built-in WebP encoder (libwebp compiled to WebAssembly) for browsers that cannot write WebP.
import createModule from '@jsquash/webp/codec/enc/webp_enc.js';
import { defaultOptions } from '@jsquash/webp/meta.js';
import wasm from '../../node_modules/@jsquash/webp/codec/enc/webp_enc.wasm?url';

let loading;

/** `image` is ImageData; `quality` is 0 to 1. */
export async function encodeWebp({ data, width, height }, quality = 0.85) {
  // Decoded by hand: the page's security policy forbids fetch, even for data: URLs.
  loading ??= createModule({ noInitialRun: true, wasmBinary: Uint8Array.from(atob(wasm.split(',')[1]), (c) => c.charCodeAt(0)) });
  const out = (await loading).encode(data, width, height, { ...defaultOptions, quality: Math.round(quality * 100) });
  if (!out) throw new Error('WebP encoding failed. The image may be too large.');
  return new Uint8Array(out);
}
