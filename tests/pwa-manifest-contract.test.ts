import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("PWA install metadata", () => {
  const manifest = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  it("declares standalone scope and any-purpose and maskable install icons", () => {
    expect(manifest.display).toBe("standalone");
    expect(manifest.scope).toBe("/");
    expect(manifest.icons).toEqual(expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192", purpose: "any" }),
      expect.objectContaining({ sizes: "512x512", purpose: "any" }),
      expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
    ]));
    for (const item of manifest.icons) {
      expect(item.src).toMatch(/^\\/icons\\/[\\w-]+\\.svg$/);
      expect(existsSync(new URL("../public" + item.src, import.meta.url))).toBe(true);
    }
  });
});
