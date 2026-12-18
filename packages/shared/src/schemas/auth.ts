import { z } from "zod";

import { DEFAULT_USER_ROLE, USER_ROLES, type UserRole } from "../constants/auth.js";

export const passwordSchema = z
  .string()
  .min(6, "Use at least 6 characters")
  .regex(/[A-Z]/, "Include at least one uppercase letter")
  .regex(/[a-z]/, "Include at least one lowercase letter");

const optionalPhotoUrlSchema = z
  .union([z.literal(""), z.url("Enter a valid photo URL")])
  .transform((value) => (value === "" ? undefined : value))
  .optional();

const registrationBaseSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(100, "Name is too long"),
  email: z.email("Enter a valid email address").transform((value) => value.toLowerCase()),
  image: optionalPhotoUrlSchema,
  password: passwordSchema,
});

/**
 * Server-side sign-up shape. `role` and `blocked` are intentionally absent:
 * Better Auth owns those fields and always assigns the Buyer default.
 */
export const signUpServerSchema = registrationBaseSchema;

export const registrationSchema = registrationBaseSchema
  .extend({
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

export const loginSchema = z.object({
  email: z.email("Enter a valid email address").transform((value) => value.toLowerCase()),
  password: z.string().min(1, "Enter your password"),
});

export type SignUpServerInput = z.infer<typeof signUpServerSchema>;
export type RegistrationInput = z.input<typeof registrationSchema>;
export type RegistrationData = z.output<typeof registrationSchema>;

export interface NewUserRegistration extends SignUpServerInput {
  role: UserRole;
}

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && (USER_ROLES as readonly string[]).includes(value);
}

/**
 * Parses public registration input and attaches the server-owned default role.
 * The returned role is for verification/tests; it is never sent to Better Auth.
 */
export function parseRegistrationInput(input: unknown): NewUserRegistration {
  const parsed = signUpServerSchema.parse(input);

  return {
    ...parsed,
    role: DEFAULT_USER_ROLE,
  };
}

export function toBetterAuthSignUpInput(input: NewUserRegistration): {
  name: string;
  email: string;
  password: string;
  image?: string;
} {
  return {
    name: input.name,
    email: input.email,
    password: input.password,
    ...(input.image ? { image: input.image } : {}),
  };
}
