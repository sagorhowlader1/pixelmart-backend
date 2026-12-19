import { describe, expect, it, vi } from "vitest";

import { createImgbbService } from "./imgbb-service.js";

const sampleBuffer = Buffer.from("server-validated-image-bytes");

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ImgBB upload service", () => {
  it("uploads an image and returns only safe public metadata", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        success: true,
        status: 200,
        data: {
          id: "abc123",
          url: "https://i.ibb.co/abc123/thumb.png",
          display_url: "https://i.ibb.co/abc123/thumb.png",
          width: "800",
          height: 600,
          delete_url: "https://ibb.co/delete/secret-token",
        },
      }),
    );
    const service = createImgbbService({
      apiKey: "test-imgbb-key",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const result = await service.uploadImage({ buffer: sampleBuffer });

    expect(result).toEqual({
      id: "abc123",
      url: "https://i.ibb.co/abc123/thumb.png",
      width: 800,
      height: 600,
    });
    expect(JSON.stringify(result)).not.toContain("delete");
    expect(JSON.stringify(result)).not.toContain("test-imgbb-key");
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.imgbb.com/1/upload?key=test-imgbb-key");
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get("image")).toBe(sampleBuffer.toString("base64"));
  });

  it("fails safely without calling ImgBB when the API key is missing or blank", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ success: true }));

    for (const apiKey of [undefined, "", "   "]) {
      const service = createImgbbService({
        apiKey,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });

      await expect(service.uploadImage({ buffer: sampleBuffer })).rejects.toMatchObject({
        name: "ApiError",
        statusCode: 503,
        code: "IMAGE_UPLOAD_NOT_CONFIGURED",
      });
    }

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("handles ImgBB API errors without exposing the API key or upstream details", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(
        {
          success: false,
          status: 400,
          error: { message: "Invalid API key test-imgbb-key" },
        },
        400,
      ),
    );
    const service = createImgbbService({
      apiKey: "test-imgbb-key",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    let thrown: unknown;
    try {
      await service.uploadImage({ buffer: sampleBuffer });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toMatchObject({
      name: "ApiError",
      statusCode: 502,
      code: "IMAGE_UPLOAD_FAILED",
    });
    expect(String(thrown)).not.toContain("test-imgbb-key");
    expect(String(thrown)).not.toContain("Invalid API key");
  });

  it("handles ImgBB success=false and malformed responses safely", async () => {
    const cases = [
      jsonResponse({ success: false, error: { message: "Rejected" } }),
      jsonResponse({ success: true, data: { id: "abc123" } }),
      jsonResponse({ success: true, data: { url: "ftp://i.ibb.co/abc123/thumb.png" } }),
      new Response("not json", { status: 500 }),
    ];

    for (const response of cases) {
      const service = createImgbbService({
        apiKey: "test-imgbb-key",
        fetchImpl: vi.fn(async () => response.clone()) as unknown as typeof fetch,
      });

      await expect(service.uploadImage({ buffer: sampleBuffer })).rejects.toMatchObject({
        statusCode: 502,
        code: "IMAGE_UPLOAD_FAILED",
      });
    }
  });

  it("handles network failures and request timeouts safely", async () => {
    const networkFailure = createImgbbService({
      apiKey: "test-imgbb-key",
      fetchImpl: vi.fn(async () => {
        throw new TypeError("network down");
      }) as unknown as typeof fetch,
    });

    await expect(networkFailure.uploadImage({ buffer: sampleBuffer })).rejects.toMatchObject({
      statusCode: 502,
      code: "IMAGE_UPLOAD_FAILED",
    });

    const timeoutFailure = createImgbbService({
      apiKey: "test-imgbb-key",
      timeoutMs: 5,
      fetchImpl: vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          }),
      ) as unknown as typeof fetch,
    });

    await expect(timeoutFailure.uploadImage({ buffer: sampleBuffer })).rejects.toMatchObject({
      statusCode: 502,
      code: "IMAGE_UPLOAD_FAILED",
    });
  });
});
