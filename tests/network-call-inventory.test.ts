import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import inventory from "../contracts/network-call-inventory-v1.json";

const roots = ["apps/web/src", "packages", "services", "android/app/src/main"];
const patterns: Readonly<Record<string, RegExp>> = {
  fetch: /\bfetch\s*\(/,
  fetcher: /\bfetcher\s*\(/,
  instance_request: /\bthis\.request\s*\(/,
  http_url_connection: /\bHttpURLConnection\b/,
  open_connection: /\bopenConnection\s*\(/,
  xhr: /\bXMLHttpRequest\b/,
  websocket: /\bWebSocket\s*\(/,
  okhttp: /\bOkHttpClient\b/,
};

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|js|jsx|kt|java)$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name) ? [path] : [];
  });
}

describe("app-initiated network call-site inventory", () => {
  it("keeps every direct runtime transport call inside the reviewed inventory", () => {
    const root = process.cwd();
    const discovered: Record<string, string[]> = {};
    for (const sourceRoot of roots) {
      for (const absolutePath of sourceFiles(resolve(root, sourceRoot))) {
        const source = readFileSync(absolutePath, "utf8");
        const matched = Object.entries(patterns)
          .filter(([, pattern]) => pattern.test(source))
          .map(([name]) => name)
          .sort();
        if (matched.length) discovered[relative(root, absolutePath).replaceAll("\\", "/")] = matched;
      }
    }

    const expected = Object.keys(inventory.entries).sort();
    expect(Object.keys(discovered).sort()).toEqual(expected);
    for (const path of expected) {
      expect(discovered[path], path).toEqual([...inventory.entries[path as keyof typeof inventory.entries].patterns].sort());
    }
  });
});
