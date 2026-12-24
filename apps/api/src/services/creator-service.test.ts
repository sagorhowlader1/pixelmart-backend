import { describe, expect, it, vi } from "vitest";

import type { PublicCreator } from "@pixelmart/shared";

import {
  createCreatorService,
  type CreatorService,
} from "./creator-service.js";
import type { CreatorRepository } from "../repositories/creator-repository.js";

const creator = (overrides: Partial<PublicCreator> = {}): PublicCreator => ({
  id: "507f1f77bcf86cd799439011",
  displayName: "Ava Seller",
  profileImage: "https://example.com/ava.png",
  publishedProductCount: 3,
  ...overrides,
});

function fakeRepository(
  overrides: Partial<CreatorRepository> = {},
): CreatorRepository {
  return {
    ensureIndexes: vi.fn(async () => undefined),
    listFeatured: vi.fn(async () => [creator()]),
    ...overrides,
  };
}

describe("creator service", () => {
  it("delegates listFeatured to the repository with the given limit", async () => {
    const repository = fakeRepository();
    const service: CreatorService = createCreatorService({ repository });

    const result = await service.listFeatured(6);

    expect(repository.listFeatured).toHaveBeenCalledWith(6);
    expect(result).toEqual([creator()]);
  });

  it("delegates listFeatured with the default limit when omitted", async () => {
    const repository = fakeRepository();
    const service: CreatorService = createCreatorService({ repository });

    await service.listFeatured();

    expect(repository.listFeatured).toHaveBeenCalledWith(undefined);
  });
});