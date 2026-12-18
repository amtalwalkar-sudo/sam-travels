import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Android native presentation configuration", () => {
  it("uses resize-safe keyboard behavior and an application-owned theme", () => {
    const manifest = readFileSync(new URL("../android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
    expect(manifest).toContain('android:windowSoftInputMode="adjustResize"');
    expect(manifest).toContain('android:theme="@style/AppTheme"');
  });
  it("provides status/navigation bar styling and a launch splash on Android 12+", () => {
    const baseTheme = readFileSync(new URL("../android/app/src/main/res/values/styles.xml", import.meta.url), "utf8");
    const splashTheme = readFileSync(new URL("../android/app/src/main/res/values-v31/styles.xml", import.meta.url), "utf8");
    expect(baseTheme).toContain("android:statusBarColor");
    expect(baseTheme).toContain("android:navigationBarColor");
    expect(splashTheme).toContain("android:windowSplashScreenBackground");
    expect(splashTheme).toContain("@drawable/splash_icon");
  });
});
