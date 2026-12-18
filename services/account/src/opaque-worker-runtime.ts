import wasmModule from "./opaque_bg.wasm";
// @ts-expect-error Generated from the pinned Serenity Kit revision by the OPAQUE build step.
import initializeOpaque, * as opaque from "./opaque.js";

let initialized: Promise<unknown> | undefined;

/** Initialize the single pinned Serenity Kit Wasm runtime once per Worker isolate. */
export async function getOpaqueServerRuntime(): Promise<typeof opaque> {
  if (!initialized) initialized = initializeOpaque(wasmModule);
  await initialized;
  return opaque;
}
