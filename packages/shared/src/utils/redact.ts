const REDACTED = "[redacted]";

export function redactUri(value: string): string {
  return value.replace(/^(mongodb(?:\+srv)?:\/\/)[^@/]+@/, `$1${REDACTED}@`);
}
