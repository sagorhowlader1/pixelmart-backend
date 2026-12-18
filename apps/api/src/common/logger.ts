type LogLevel = "info" | "warn" | "error";

const levels: Record<LogLevel, number> = {
  info: 0,
  warn: 1,
  error: 2,
};

const minimumLevel: LogLevel = envIsTest() ? "error" : "info";

function envIsTest(): boolean {
  return process.env.NODE_ENV === "test";
}

function write(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
  if (levels[level] < levels[minimumLevel]) {
    return;
  }

  const entry = {
    level,
    message,
    time: new Date().toISOString(),
    ...(meta ? { meta } : {}),
  };

  const serialized = JSON.stringify(entry);
  const target = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  target(serialized);
}

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) => write("info", message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => write("warn", message, meta),
  error: (message: string, meta?: Record<string, unknown>) => write("error", message, meta),
};
