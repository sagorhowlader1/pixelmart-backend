import type { Collection, Document } from "mongodb";

import { getDatabase } from "./client.js";

export function getCollection<TDocument extends Document>(name: string): Collection<TDocument> {
  return getDatabase().collection<TDocument>(name);
}
