export type DomActionTextSurfaceInput = {
  tagName: string;
  role?: string | null;
  contentEditable?: string | null;
  ariaMultiline?: string | null;
  dataLexicalEditor?: string | null;
  dataSlateEditor?: string | null;
  className?: string | null;
};

export type DomActionValueMetadata = {
  hasValue: boolean;
  valueLength: number;
};

export function createDomActionValueMetadata(value: string): DomActionValueMetadata {
  return {
    hasValue: value.length > 0,
    valueLength: value.length,
  };
}

export function shouldRedactDomActionText(input: DomActionTextSurfaceInput): boolean {
  const tagName = input.tagName.trim().toLowerCase();
  if (tagName === "input" || tagName === "textarea" || tagName === "select") {
    return true;
  }

  const role = input.role?.trim().toLowerCase();
  if (role === "textbox") {
    return true;
  }

  const contentEditable = input.contentEditable?.trim().toLowerCase();
  if (contentEditable === "true" || contentEditable === "plaintext-only") {
    return true;
  }

  if (input.ariaMultiline?.trim().toLowerCase() === "true") {
    return true;
  }

  if (input.dataLexicalEditor?.trim().toLowerCase() === "true" || input.dataSlateEditor?.trim().toLowerCase() === "true") {
    return true;
  }

  return /\b(?:ProseMirror|ql-editor)\b/u.test(input.className ?? "");
}
