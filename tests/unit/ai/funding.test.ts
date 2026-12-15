import { it, expect, vi } from "vitest";
import type { Request, Response } from "express";
import { EventEmitter } from "node:events";
import { allowFunding } from "@services/ai/rate-limit/rate-limit";
it("settles a denied request without next and bypasses the app budget for personal keys", async () => {
  const res = new EventEmitter() as Response;
  const denied = vi.fn(() => {
    res.emit("finish");
  });
  expect(await allowFunding({} as Request, res, "fallback", denied)).toBe(
    false,
  );
  expect(await allowFunding({} as Request, res, "byok", denied)).toBe(true);
  expect(denied).toHaveBeenCalledTimes(1);
  expect(res.listenerCount("close")).toBe(0);
});
