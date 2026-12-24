import type { PublicCreator } from "@pixelmart/shared";

import type { CreatorRepository } from "../repositories/creator-repository.js";

export interface CreatorService {
  listFeatured(limit?: number): Promise<PublicCreator[]>;
}

export interface CreatorServiceDependencies {
  repository: CreatorRepository;
}

export function createCreatorService(
  dependencies: CreatorServiceDependencies,
): CreatorService {
  return {
    async listFeatured(limit?: number): Promise<PublicCreator[]> {
      return dependencies.repository.listFeatured(limit);
    },
  };
}