import { describe, expect, test } from "vitest";

import {
  createDomActionValueMetadata,
  shouldRedactDomActionText,
} from "../src/dom-action-redaction.js";

describe("DOM action redaction", () => {
  test("summarizes values without exposing the original content", () => {
    const metadata = createDomActionValueMetadata("secret-one-time-code");

    expect(metadata).toEqual({
      hasValue: true,
      valueLength: "secret-one-time-code".length,
    });
    expect(JSON.stringify(metadata)).not.toContain("secret-one-time-code");
  });

  test("redacts text-entry and editor surfaces", () => {
    const sensitiveSurfaces = [
      { tagName: "input" },
      { tagName: "textarea" },
      { tagName: "select" },
      { tagName: "div", role: "textbox" },
      { tagName: "div", contentEditable: "true" },
      { tagName: "div", contentEditable: "plaintext-only" },
      { tagName: "div", ariaMultiline: "true" },
      { tagName: "div", dataLexicalEditor: "true" },
      { tagName: "div", dataSlateEditor: "true" },
      { tagName: "div", className: "ProseMirror" },
      { tagName: "div", className: "ql-editor" },
    ];

    for (const surface of sensitiveSurfaces) {
      expect(shouldRedactDomActionText(surface), JSON.stringify(surface)).toBe(true);
    }
  });

  test("keeps non-editor control labels visible", () => {
    expect(shouldRedactDomActionText({ tagName: "button" })).toBe(false);
    expect(shouldRedactDomActionText({ tagName: "a", role: "link" })).toBe(false);
  });
});
