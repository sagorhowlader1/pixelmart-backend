import type {
  AuthenticatedUser,
  CategoryCreateData,
  CategoryUpdateData,
  CategoryView,
} from "@pixelmart/shared";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../common/api-error.js";
import type { CategoryRepository } from "../repositories/category-repository.js";
import { createCategoryService } from "./category-service.js";

const admin: AuthenticatedUser = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.com",
  role: "admin",
  blocked: false,
};

const buyer: AuthenticatedUser = {
  id: "buyer-1",
  name: "Ava Maker",
  email: "ava@example.com",
  role: "buyer",
  blocked: false,
};

const seller: AuthenticatedUser = { ...buyer, id: "seller-1", role: "seller" };

const createData: CategoryCreateData = {
  name: "Digital Art",
  description: "Assets for makers",
};

function view(overrides: Partial<CategoryView> = {}): CategoryView {
  return {
    id: "507f1f77bcf86cd799439011",
    name: "Digital Art",
    slug: "digital-art",
    description: "Assets for makers",
    active: true,
    productCount: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function fakeRepository(overrides: Partial<CategoryRepository> = {}): CategoryRepository {
  return {
    ensureIndexes: vi.fn(async () => undefined),
    list: vi.fn(async () => [view()]),
    findById: vi.fn(async () => view()),
    findDuplicate: vi.fn(async () => false),
    create: vi.fn(async (data: CategoryCreateData) =>
      view({
        name: data.name,
        slug: data.slug ?? "digital-art",
        description: data.description ?? "",
      }),
    ),
    update: vi.fn(async (_id: string, data: CategoryUpdateData) =>
      view({
        name: data.name ?? "Digital Art",
        slug: data.slug ?? "digital-art",
        description: data.description ?? "Assets for makers",
        active: data.active ?? true,
      }),
    ),
    deactivate: vi.fn(async () => view({ active: false })),
    ...overrides,
  };
}

describe("category service", () => {
  it("allows an admin to create a category", async () => {
    const repository = fakeRepository();
    const service = createCategoryService({ repository });

    const category = await service.create(admin, createData);

    expect(category.name).toBe("Digital Art");
    expect(repository.findDuplicate).toHaveBeenCalledWith("Digital Art", "digital-art");
    expect(repository.create).toHaveBeenCalledWith(createData);
  });

  it("rejects duplicate names and slugs", async () => {
    const repository = fakeRepository({ findDuplicate: vi.fn(async () => true) });
    const service = createCategoryService({ repository });

    await expect(service.create(admin, createData)).rejects.toMatchObject({
      statusCode: 409,
      code: "CATEGORY_ALREADY_EXISTS",
    });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("blocks buyer and seller mutations", async () => {
    const repository = fakeRepository();
    const service = createCategoryService({ repository });
    const update: CategoryUpdateData = { name: "New Name" };

    await expect(service.create(buyer, createData)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    await expect(service.update(seller, view().id, update)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    await expect(service.deactivate(buyer, view().id)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.update).not.toHaveBeenCalled();
    expect(repository.deactivate).not.toHaveBeenCalled();
  });

  it("updates an existing category and excludes it from duplicate checks", async () => {
    const repository = fakeRepository();
    const service = createCategoryService({ repository });

    const category = await service.update(admin, view().id, { name: "New Name" });

    expect(category.name).toBe("New Name");
    expect(repository.findDuplicate).toHaveBeenCalledWith("New Name", "new-name", view().id);
    expect(repository.update).toHaveBeenCalledWith(view().id, { name: "New Name" });
  });

  it("deactivates an empty category", async () => {
    const repository = fakeRepository();
    const service = createCategoryService({ repository });

    const category = await service.deactivate(admin, view().id);

    expect(category.active).toBe(false);
    expect(repository.deactivate).toHaveBeenCalledWith(view().id);
  });

  it("propagates product-reference protection", async () => {
    const repository = fakeRepository({
      deactivate: vi.fn(async () => {
        throw new ApiError(409, "CATEGORY_IN_USE", "Category is referenced by products.");
      }),
    });
    const service = createCategoryService({ repository });

    await expect(service.deactivate(admin, view().id)).rejects.toMatchObject({
      statusCode: 409,
      code: "CATEGORY_IN_USE",
    });
  });

  it("lists active and inactive sets", async () => {
    const repository = fakeRepository();
    const service = createCategoryService({ repository });

    await service.list(false);
    await service.list(true);

    expect(repository.list).toHaveBeenNthCalledWith(1, false);
    expect(repository.list).toHaveBeenNthCalledWith(2, true);
  });
});
