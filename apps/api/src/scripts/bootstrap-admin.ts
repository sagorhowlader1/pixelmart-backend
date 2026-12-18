import path from "node:path";
import { pathToFileURL } from "node:url";

import { environmentSchema } from "@pixelmart/shared";
import { config as loadDotenv } from "dotenv";
import { MongoClient } from "mongodb";

import { logger } from "../common/logger.js";

export const PRODUCTION_CONFIRMATION_FLAG = "--confirm-production";

export interface BootstrapAdminConfig {
  nodeEnv: "development" | "test" | "production";
  adminEmails: string[];
  confirmProduction: boolean;
  mongodbUri: string;
  mongodbDbName: string;
}

export interface BootstrapAdminResult {
  allowlisted: number;
  matched: number;
  promoted: number;
  alreadyAdmin: number;
  missing: number;
}

export interface BootstrapUserRecord {
  email?: unknown;
  role?: unknown;
}

interface BootstrapUsersCollection {
  find(filter: { email: { $in: string[] } }): {
    project(projection: { email: 1; role: 1 }): { toArray(): Promise<BootstrapUserRecord[]> };
  };
  updateOne(
    filter: { email: string; role: { $ne: "admin" } },
    update: { $set: { role: "admin" } },
  ): Promise<{ matchedCount: number; modifiedCount: number }>;
}

export function parseAdminBootstrapEmails(value: string | undefined): string[] {
  if (!value) {
    return [];
  }

  const emails = value
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

  return [...new Set(emails)];
}

export function hasProductionConfirmation(args: string[]): boolean {
  return args.includes(PRODUCTION_CONFIRMATION_FLAG);
}

export function assertBootstrapAllowed(config: Pick<BootstrapAdminConfig, "nodeEnv" | "adminEmails" | "confirmProduction">): void {
  if (config.adminEmails.length === 0) {
    throw new Error(
      "ADMIN_BOOTSTRAP_EMAILS must contain at least one explicitly allowlisted email address.",
    );
  }

  if (config.nodeEnv === "production" && !config.confirmProduction) {
    throw new Error(
      `Refusing to run in production without explicit confirmation. Re-run with ${PRODUCTION_CONFIRMATION_FLAG}.`,
    );
  }
}

export async function bootstrapAdminUsers(
  users: BootstrapUsersCollection,
  adminEmails: string[],
): Promise<BootstrapAdminResult> {
  const existing = await users.find({ email: { $in: adminEmails } }).project({ email: 1, role: 1 }).toArray();
  const existingByEmail = new Map<string, BootstrapUserRecord>();

  for (const user of existing) {
    if (typeof user.email === "string") {
      existingByEmail.set(user.email.toLowerCase(), user);
    }
  }

  let promoted = 0;
  let alreadyAdmin = 0;
  let missing = 0;

  for (const email of adminEmails) {
    const user = existingByEmail.get(email);

    if (!user) {
      missing += 1;
      continue;
    }

    if (user.role === "admin") {
      alreadyAdmin += 1;
      continue;
    }

    const result = await users.updateOne({ email, role: { $ne: "admin" } }, { $set: { role: "admin" } });
    if (result.modifiedCount === 1 || result.matchedCount === 1) {
      promoted += 1;
    }
  }

  return {
    allowlisted: adminEmails.length,
    matched: existingByEmail.size,
    promoted,
    alreadyAdmin,
    missing,
  };
}

export function readBootstrapConfig(
  envSource: NodeJS.ProcessEnv,
  args: string[],
): BootstrapAdminConfig {
  const parsed = environmentSchema.safeParse(envSource);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`)
      .join("; ");

    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return {
    nodeEnv: parsed.data.NODE_ENV,
    adminEmails: parseAdminBootstrapEmails(parsed.data.ADMIN_BOOTSTRAP_EMAILS),
    confirmProduction: hasProductionConfirmation(args),
    mongodbUri: parsed.data.MONGODB_URI,
    mongodbDbName: parsed.data.MONGODB_DB_NAME,
  };
}

export async function runBootstrapAdmin(
  envSource: NodeJS.ProcessEnv = process.env,
  args: string[] = process.argv.slice(2),
): Promise<BootstrapAdminResult> {
  loadDotenv({ path: path.resolve(process.cwd(), "../../.env") });
  loadDotenv({ path: path.resolve(process.cwd(), ".env") });

  const config = readBootstrapConfig(envSource, args);
  assertBootstrapAllowed(config);

  const client = new MongoClient(config.mongodbUri, {
    serverSelectionTimeoutMS: 5_000,
  });

  try {
    await client.connect();
    const database = client.db(config.mongodbDbName);
    const users = database.collection("user") as unknown as BootstrapUsersCollection;
    const result = await bootstrapAdminUsers(users, config.adminEmails);

    logger.info("Admin bootstrap completed", {
      nodeEnv: config.nodeEnv,
      allowlistedCount: result.allowlisted,
      matchedCount: result.matched,
      promotedCount: result.promoted,
      alreadyAdminCount: result.alreadyAdmin,
      missingCount: result.missing,
    });

    return result;
  } finally {
    await client.close().catch(() => undefined);
  }
}

function isDirectExecution(argvEntry: string | undefined): boolean {
  if (!argvEntry) {
    return false;
  }

  return import.meta.url === pathToFileURL(argvEntry).href;
}

if (isDirectExecution(process.argv[1])) {
  runBootstrapAdmin().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Admin bootstrap failed.";
    logger.error("Admin bootstrap failed", { message });
    process.exitCode = 1;
  });
}
