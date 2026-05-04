import readline from "node:readline";

import { createBridgeRuntime } from "./runtime.js";
import type { BridgeRequest } from "./types.js";

const runtime = createBridgeRuntime({ emit });
const { router, diagnostics } = runtime;

void diagnostics.record("bridge.started", {
  pid: process.pid,
  node: process.version,
  platform: process.platform,
});

const lineReader = readline.createInterface({
  input: process.stdin,
});
let shuttingDown = false;

process.stdout.on("error", (error) => {
  if (handleOutputError(error)) {
    return;
  }
  throw error;
});
process.stdin.on("end", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});
process.on("SIGINT", () => {
  void shutdown();
});

lineReader.on("line", async (line) => {
  if (!line.trim()) {
    return;
  }

  const request = JSON.parse(line) as BridgeRequest;
  const response = await router.handle(request, { emit });
  writeJsonLine(response);
});

function emit(event: unknown): void {
  writeJsonLine({ event });
}

function writeJsonLine(payload: unknown): boolean {
  try {
    process.stdout.write(`${JSON.stringify(payload)}\n`);
    return true;
  } catch (error) {
    if (handleOutputError(error)) {
      return false;
    }
    throw error;
  }
}

function handleOutputError(error: unknown): boolean {
  if (!isBrokenPipeError(error)) {
    return false;
  }

  void shutdown();
  return true;
}

async function shutdown(): Promise<void> {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  lineReader.close();
  await runtime.shutdown().catch(() => undefined);
  process.exit(0);
}

function isBrokenPipeError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    ((error as { code?: string }).code === "EPIPE" || (error as { code?: string }).code === "ERR_STREAM_DESTROYED")
  );
}
