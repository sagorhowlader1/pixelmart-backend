import {
  toCategorySlug,
  type AuthenticatedUser,
  type CategoryCreateData,
  type CategoryUpdateData,
  type CategoryView,
} from "@pixelmart/shared";

import { ApiError } from "../common/api-error.js";
import type { CategoryRepository } from "../repositories/category-repository.js";

export interface CategoryService {
  list(includeInactive: boolean): Promise<CategoryView[]>;
  create(user: AuthenticatedUser, data: CategoryCreateData): Promise<CategoryView>;
  update(user: AuthenticatedUser, id: string, data: CategoryUpdateData): Promise<CategoryView>;
  deactivate(user: AuthenticatedUser, id: string): Promise<CategoryView>;
}

export interface CategoryServiceDependencies {
  repository: CategoryRepository;
}

function assertAdmin(user: AuthenticatedUser): void {
  if (user.role !== "admin") {
    throw new ApiError(403, "FORBIDDEN", "Only Admin accounts can manage categories.");
  }
}

function duplicateError(): ApiError {
  return new ApiError(
    409,
    "CATEGORY_ALREADY_EXISTS",
    "A category with this name or slug already exists.",
  );
}

export function createCategoryService(dependencies: CategoryServiceDependencies): CategoryService {
  const repository = dependencies.repository;

  return {
    list: (includeInactive) => repository.list(includeInactive),

    async create(user, data) {
      assertAdmin(user);

      const slug = data.slug ?? toCategorySlug(data.name);
      if (await repository.findDuplicate(data.name, slug)) {
        throw duplicateError();
      }

      return repository.create(data);
    },

    async update(user, id, data) {
      assertAdmin(user);

      const name = data.name;
      const slug = data.slug ?? (name ? toCategorySlug(name) : undefined);

      if (name !== undefined || slug !== undefined) {
        const existing = await repository.findById(id);
        if (!existing) {
          throw new ApiError(404, "CATEGORY_NOT_FOUND", "Category not found.");
        }

        if (await repository.findDuplicate(name ?? existing.name, slug ?? existing.slug, id)) {
          throw duplicateError();
        }
      }

      return repository.update(id, data);
    },

    async deactivate(user, id) {
      assertAdmin(user);
      return repository.deactivate(id);
    },
  };
}
