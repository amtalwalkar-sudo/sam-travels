import { describe, it, expect, vi } from "vitest";
import { NetworkGateway } from "../packages/core/src/network";

describe("NetworkGateway", () => {
  it("does not require a persisted app-level Internet Access toggle", async () => {
    const operation = vi.fn(async () => "ok");
    const gateway = new NetworkGateway();
    await expect(gateway.run(operation)).resolves.toBe("ok");
    expect(operation).toHaveBeenCalledOnce();
  });
});
