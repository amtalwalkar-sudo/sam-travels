import { describe, expect, it } from "vitest";
import { enqueueSerialWork } from "../packages/application/src/serial-work-queue";

describe("retry-safe serial draft queue", () => {
  it("continues later writes after an earlier draft write rejects", async () => {
    const queues = new Map<string, Promise<void>>();
    const attempted: string[] = [];
    const first = enqueueSerialWork(queues, "trip-1", async () => {
      attempted.push("failed");
      throw new Error("storage_unavailable");
    });
    const second = enqueueSerialWork(queues, "trip-1", async () => {
      attempted.push("retry");
    });
    await expect(first).rejects.toThrow("storage_unavailable");
    await expect(second).resolves.toBeUndefined();
    expect(attempted).toEqual(["failed", "retry"]);
  });

  it("serializes writes for one trip while allowing independent trips to proceed", async () => {
    const queues = new Map<string, Promise<void>>();
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const first = enqueueSerialWork(queues, "trip-a", async () => {
      order.push("a-start");
      await gate;
      order.push("a-end");
    });
    const second = enqueueSerialWork(queues, "trip-a", async () => { order.push("a-next"); });
    const other = enqueueSerialWork(queues, "trip-b", async () => { order.push("b"); });
    await other;
    expect(order).toEqual(["a-start", "b"]);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(["a-start", "b", "a-end", "a-next"]);
  });
});
