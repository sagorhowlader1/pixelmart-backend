import { MongoClient, type Db } from "mongodb";

import type { MongodbState } from "@pixelmart/shared";

import { env } from "../config/env.js";
import { ApiError } from "../common/api-error.js";
import { logger } from "../common/logger.js";

let client: MongoClient | null = null;
let database: Db | null = null;
let connectionState: MongodbState = "disconnected";

export function getConnectionState(): MongodbState {
  return connectionState;
}

export async function connectDatabase(): Promise<Db> {
  if (database) {
    return database;
  }

  connectionState = "connecting";
  const nextClient = new MongoClient(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5_000,
  });

  try {
    await nextClient.connect();
    const nextDatabase = nextClient.db(env.MONGODB_DB_NAME);
    await nextDatabase.admin().ping();

    client = nextClient;
    database = nextDatabase;
    connectionState = "connected";

    logger.info("MongoDB connection established");
    return database;
  } catch (error) {
    connectionState = "disconnected";
    await nextClient.close().catch(() => undefined);

    const reason = error instanceof Error ? error.message : "unknown error";
    logger.warn("MongoDB connection unavailable", { reason });
    throw error;
  }
}

export function getDatabase(): Db {
  if (!database) {
    throw new ApiError(
      503,
      "DATABASE_UNAVAILABLE",
      "MongoDB is not connected. Check MONGODB_URI and database availability.",
    );
  }

  return database;
}

export async function closeDatabase(): Promise<void> {
  if (client) {
    await client.close();
    logger.info("MongoDB connection closed");
  }

  client = null;
  database = null;
  connectionState = "disconnected";
}
