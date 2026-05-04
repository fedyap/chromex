import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, test } from "vitest";

describe("content script storage boundary", () => {
  const contentSource = readFileSync(resolve(process.cwd(), "src/content/index.ts"), "utf8");

  test("does not read chrome storage from content scripts", () => {
    expect(contentSource).not.toContain("chrome.storage");
  });

  test("does not fallback to filled input values for DOM action labels", () => {
    expect(contentSource).toContain("getElementLabel(element, redactText)");
    expect(contentSource).not.toContain("HTMLInputElement ? element.value");
  });
});
