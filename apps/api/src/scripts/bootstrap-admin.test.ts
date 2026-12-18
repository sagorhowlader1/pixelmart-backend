import { describe, expect, it, vi } from "vitest";

import {
  assertBootstrapAllowed,
  bootstrapAdminUsers,
  hasProductionConfirmation,
  parseAdminBootstrapEmails,
  PRODUCTION_CONFIRMATION_FLAG,
  readBootstrapConfig,
} from "./bootstrap-admin.js";

interface FakeUser {
  email: string;
  role: "admin" | "seller" | "buyer";
}

function createFakeUsersCollection(seed: FakeUser[]) {
  const users = [...seed];

  return {
    users,
    collection: {
      find(filter: { email: { $in: string[] } }) {
        return {
          project() {
            return {
              async toArray() {
                return users.filter((user) => filter.email.$in.includes(user.email));
              },
            };
          },
        };
      },
      async updateOne(
        filter: { email: string; role: { $ne: "admin" } },
        update: { $set: { role: "admin" } },
      ) {
        const user = users.find((candidate) => candidate.email === filter.email);
        if (!user || user.role === "admin") {
          return { matchedCount: 0, modifiedCount: 0 };
        }

        user.role = update.$set.role;
        return { matchedCount: 1, modifiedCount: 1 };
      },
    },
  };
}

describe("admin bootstrap script", () => {
  it("parses, normalizes, and de-duplicates allowlisted emails", () => {
    expect(parseAdminBootstrapEmails(" Admin@Example.com,other@example.com,admin@example.com,, ")).toEqual([
      "admin@example.com",
      "other@example.com",
    ]);
    expect(parseAdminBootstrapEmails(undefined)).toEqual([]);
  });

  it("detects explicit production confirmation flag", () => {
    expect(hasProductionConfirmation([PRODUCTION_CONFIRMATION_FLAG])).toBe(true);
    expect(hasProductionConfirmation(["--other"])).toBe(false);
  });

  it("requires an allowlist and explicit production confirmation", () => {
    expect(() =>
      assertBootstrapAllowed({
        nodeEnv: "development",
        adminEmails: [],
        confirmProduction: false,
      }),
    ).toThrow(/ADMIN_BOOTSTRAP_EMAILS/);

    expect(() =>
      assertBootstrapAllowed({
        nodeEnv: "production",
        adminEmails: ["admin@example.com"],
        confirmProduction: false,
      }),
    ).toThrow(/--confirm-production/);

    expect(() =>
      assertBootstrapAllowed({
        nodeEnv: "production",
        adminEmails: ["admin@example.com"],
        confirmProduction: true,
      }),
    ).not.toThrow();
  });

  it("promotes only explicitly allowlisted existing users", async () => {
    const fake = createFakeUsersCollection([
      { email: "admin@example.com", role: "buyer" },
      { email: "already@example.com", role: "admin" },
      { email: "other@example.com", role: "buyer" },
    ]);

    const result = await bootstrapAdminUsers(fake.collection, [
      "admin@example.com",
      "missing@example.com",
      "already@example.com",
    ]);

    expect(result).toEqual({
      allowlisted: 3,
      matched: 2,
      promoted: 1,
      alreadyAdmin: 1,
      missing: 1,
    });
    expect(fake.users).toEqual([
      { email: "admin@example.com", role: "admin" },
      { email: "already@example.com", role: "admin" },
      { email: "other@example.com", role: "buyer" },
    ]);
  });

  it("reads config from environment without exposing secrets", () => {
    const config = readBootstrapConfig(
      {
        NODE_ENV: "development",
        MONGODB_URI: "mongodb://127.0.0.1:27017",
        MONGODB_DB_NAME: "pixelmart",
        API_PORT: "4000",
        API_BASE_URL: "http://127.0.0.1:4000",
        WEB_ORIGIN: "http://127.0.0.1:3000",
        ADMIN_BOOTSTRAP_EMAILS: "Owner@Example.com",
      },
      [],
    );

    expect(config.adminEmails).toEqual(["owner@example.com"]);
    expect(config.nodeEnv).toBe("development");
    expect(config.confirmProduction).toBe(false);
  });

  it("fails config parsing when required env is invalid", () => {
    expect(() => readBootstrapConfig({ NODE_ENV: "development" }, [])).toThrow(/Invalid environment configuration/);
  });

  it("does not call update logic for users outside allowlist", async () => {
    const fake = createFakeUsersCollection([{ email: "other@example.com", role: "buyer" }]);
    const updateSpy = vi.spyOn(fake.collection, "updateOne");

    const result = await bootstrapAdminUsers(fake.collection, ["missing@example.com"]);

    expect(result).toEqual({
      allowlisted: 1,
      matched: 0,
      promoted: 0,
      alreadyAdmin: 0,
      missing: 1,
    });
    expect(updateSpy).not.toHaveBeenCalled();
    expect(fake.users[0]?.role).toBe("buyer");
  });
});
