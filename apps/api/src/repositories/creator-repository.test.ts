import type { Collection } from "mongodb";
import { describe, expect, it, vi } from "vitest";

import type { PublicCreator } from "@pixelmart/shared";

import {
  createCreatorRepository,
  type CreatorRepository,
} from "./creator-repository.js";

function fakeUsers(): {
  collection: Collection<Record<string, unknown>>;
  stubs: { aggregate: ReturnType<typeof vi.fn> };
} {
  const stubs = {
    aggregate: vi.fn(
      (_pipeline?: unknown[]): { toArray: () => Promise<PublicCreator[]> } => ({
        toArray: async (): Promise<PublicCreator[]> => [],
      }),
    ),
  };

  return {
    collection: stubs as unknown as Collection<Record<string, unknown>>,
    stubs,
  };
}

describe("creator repository", () => {
  it("lists top sellers with published product counts via a single aggregation", async () => {
    const users = fakeUsers();
    users.stubs.aggregate.mockReturnValue({
      toArray: async (): Promise<PublicCreator[]> => [
        {
          id: "507f1f77bcf86cd799439011",
          displayName: "Ava Seller",
          profileImage: "https://example.com/ava.png",
          publishedProductCount: 12,
        },
      ],
    });

    const repository: CreatorRepository = createCreatorRepository({
      users: () => users.collection,
    });

    const result = await repository.listFeatured(6);

    expect(users.stubs.aggregate).toHaveBeenCalledTimes(1);
    const pipeline = users.stubs.aggregate.mock.calls[0]?.[0] as unknown[];

    // First stage restricts to sellers.
    expect(pipeline[0]).toEqual({ $match: { role: "seller" } });

    // A single $lookup aggregates published product counts (no per-seller queries).
    const lookupStage = (pipeline as Record<string, unknown>[]).find(
      (stage) => stage.$lookup !== undefined,
    )?.$lookup as { from: string; pipeline: unknown[] };
    expect(lookupStage.from).toBe("products");
    const lookupStages = lookupStage.pipeline as Record<string, unknown>[];
    const countMatch = lookupStages.find((stage) => stage.$match !== undefined)?.$match as Record<string, unknown>;
    expect(JSON.stringify(countMatch)).toContain("PUBLISHED");
    expect(lookupStages.some((stage) => stage.$count !== undefined)).toBe(true);

    // Only sellers with >0 published products, sorted by count desc then _id asc, limited.
    const matchZero = (pipeline as Record<string, unknown>[]).find(
      (stage) => stage.$match !== undefined && JSON.stringify(stage.$match).includes("publishedProductCount"),
    );
    expect(matchZero).toBeDefined();
    const sortStage = (pipeline as Record<string, unknown>[]).find((stage) => stage.$sort !== undefined)
      ?.$sort as Record<string, number>;
    expect(sortStage).toEqual({ publishedProductCount: -1, _id: 1 });
    const limitStage = (pipeline as Record<string, unknown>[]).find((stage) => stage.$limit !== undefined)
      ?.$limit;
    expect(limitStage).toBe(6);

    // Only public DTO fields are projected.
    const projectStage = (pipeline as Record<string, unknown>[]).find((stage) => stage.$project !== undefined)
      ?.$project as Record<string, unknown>;
    expect(projectStage).toEqual({
      _id: 0,
      id: "$_id.toString()",
      displayName: "$name",
      profileImage: { $ifNull: ["$image", null] },
      publishedProductCount: 1,
    });
    expect(JSON.stringify(projectStage)).not.toContain("email");

    expect(result).toEqual([
      {
        id: "507f1f77bcf86cd799439011",
        displayName: "Ava Seller",
        profileImage: "https://example.com/ava.png",
        publishedProductCount: 12,
      },
    ]);
  });

  it("caps the limit at the maximum of 6", async () => {
    const users = fakeUsers();
    users.stubs.aggregate.mockReturnValue({
      toArray: async (): Promise<PublicCreator[]> => [],
    });
    const repository = createCreatorRepository({ users: () => users.collection });

    await repository.listFeatured(50);

    const pipeline = users.stubs.aggregate.mock.calls[0]?.[0] as Record<string, unknown>[];
    const limitStage = pipeline.find((stage) => stage.$limit !== undefined)?.$limit;
    expect(limitStage).toBe(6);
  });

  it("applies a default limit when none is provided", async () => {
    const users = fakeUsers();
    users.stubs.aggregate.mockReturnValue({
      toArray: async (): Promise<PublicCreator[]> => [],
    });
    const repository = createCreatorRepository({ users: () => users.collection });

    await repository.listFeatured();

    const pipeline = users.stubs.aggregate.mock.calls[0]?.[0] as Record<string, unknown>[];
    const limitStage = pipeline.find((stage) => stage.$limit !== undefined)?.$limit;
    expect(limitStage).toBe(6);
  });

  it("returns an empty list when there are no creators", async () => {
    const users = fakeUsers();
    users.stubs.aggregate.mockReturnValue({
      toArray: async (): Promise<PublicCreator[]> => [],
    });
    const repository = createCreatorRepository({ users: () => users.collection });

    await expect(repository.listFeatured()).resolves.toEqual([]);
  });
});