import type { AuthenticatedUser } from "@pixelmart/shared";
import { DEFAULT_USER_ROLE, isUserRole } from "@pixelmart/shared";
import { ObjectId, type Document, type WithId } from "mongodb";

import { getCollection } from "../db/collections.js";

interface UserDocument extends Document {
  name: string;
  email: string;
  image?: string | null;
  role?: unknown;
  blocked?: unknown;
}

function toObjectId(id: string): ObjectId | null {
  if (!ObjectId.isValid(id)) {
    return null;
  }

  return new ObjectId(id);
}

export async function findAuthUserById(id: string): Promise<AuthenticatedUser | null> {
  const objectId = toObjectId(id);
  if (!objectId) {
    return null;
  }

  const user = await getCollection<UserDocument>("user").findOne(
    { _id: objectId },
    {
      projection: {
        _id: 1,
        name: 1,
        email: 1,
        image: 1,
        role: 1,
        blocked: 1,
      },
    },
  );

  if (!user || typeof user.name !== "string" || typeof user.email !== "string") {
    return null;
  }

  const typedUser = user as WithId<UserDocument>;

  return {
    id: typedUser._id.toHexString(),
    name: typedUser.name,
    email: typedUser.email,
    image: typeof typedUser.image === "string" ? typedUser.image : null,
    role: isUserRole(typedUser.role) ? typedUser.role : DEFAULT_USER_ROLE,
    blocked: typedUser.blocked === true,
  };
}
