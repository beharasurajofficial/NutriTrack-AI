import { afterEach, describe, expect, it, vi } from "vitest";
import { create, request } from "../src/api";

afterEach(() => vi.unstubAllGlobals());

describe("pilot API", () => {
  it("accepts an empty successful registration response", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({headerName:"X-CSRF-TOKEN",token:"csrf"})))
      .mockResolvedValueOnce(new Response(null, {status:201}));
    vi.stubGlobal("fetch", fetch);
    await expect(create("/api/v1/auth/register", {email:"test@example.invalid"})).resolves.toBeUndefined();
    expect(fetch.mock.calls[1][1].headers.get("X-CSRF-TOKEN")).toBe("csrf");
  });

  it("refreshes an expired access session and retries an authorized read", async () => {
    vi.stubGlobal("navigator", {locks:undefined});
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(null, {status:401}))
      .mockResolvedValueOnce(new Response(JSON.stringify({authenticated:false})))
      .mockResolvedValueOnce(new Response(JSON.stringify({headerName:"X-CSRF-TOKEN",token:"csrf"})))
      .mockResolvedValueOnce(new Response(null, {status:204}))
      .mockResolvedValueOnce(new Response(JSON.stringify([{name:"Dal"}])));
    vi.stubGlobal("fetch",fetch);
    await expect(request("/api/v1/meals")).resolves.toEqual([{name:"Dal"}]);
    expect(fetch.mock.calls.map(call => call[0])).toEqual([
      "/api/v1/meals", "/api/v1/session", "/api/v1/csrf", "/api/v1/auth/refresh", "/api/v1/meals",
    ]);
  });

  it("preserves provider status for manual logging fallback", async () => {
    vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(null,{status:503})));
    await expect(request("/api/v1/analyses")).rejects.toMatchObject({status:503});
  });
});
