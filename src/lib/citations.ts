import type { DocumentItem } from "../types/library";

function asciiSlug(value: string, fallback: string): string {
  const cleaned = value
    .normalize("NFKD")
    .replace(/[^\x00-\x7F]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "")
    .toLowerCase();
  return cleaned || fallback;
}

function buildBibtexKey(doc: DocumentItem): string {
  const firstAuthor = doc.authors.split(/[,&;]|\band\b/i)[0]?.trim() ?? "";
  const lastName = firstAuthor.split(/\s+/).filter(Boolean).pop() ?? "";
  const authorPart = asciiSlug(lastName, "doc");
  const yearPart = doc.year ? String(doc.year) : "";
  const titleWord =
    doc.title
      .split(/\s+/)
      .find((w) => w.replace(/[^a-zA-Z0-9]/g, "").length >= 3) ?? "item";
  const titlePart = asciiSlug(titleWord, "item").slice(0, 14);
  return `${authorPart}${yearPart}${titlePart}`;
}

export function formatBibtex(doc: DocumentItem): string {
  const entryType = doc.kind === "paper" ? "article" : "book";
  const key = buildBibtexKey(doc);
  const fields: Array<[string, string]> = [["title", doc.title]];

  if (doc.authors.trim()) fields.push(["author", doc.authors.trim()]);
  if (doc.year) fields.push(["year", String(doc.year)]);
  if (doc.venue?.trim()) {
    fields.push([doc.kind === "paper" ? "journal" : "publisher", doc.venue.trim()]);
  }
  if (doc.doi?.trim()) fields.push(["doi", doc.doi.trim()]);
  if (doc.arxivId?.trim()) {
    fields.push(["eprint", doc.arxivId.trim()]);
    fields.push(["archivePrefix", "arXiv"]);
  }

  const body = fields
    .map(([k, v]) => `  ${k} = {${v.replace(/[{}]/g, "")}}`)
    .join(",\n");
  return `@${entryType}{${key},\n${body}\n}`;
}

export function formatPlainCitation(doc: DocumentItem): string {
  const parts: string[] = [];
  const authors = doc.authors.trim();
  if (authors && doc.year) {
    parts.push(`${authors} (${doc.year}).`);
  } else if (authors) {
    parts.push(`${authors}.`);
  } else if (doc.year) {
    parts.push(`(${doc.year}).`);
  }
  parts.push(`${doc.title.trim()}.`);
  if (doc.venue?.trim()) parts.push(`${doc.venue.trim()}.`);
  if (doc.doi?.trim()) parts.push(`https://doi.org/${doc.doi.trim()}`);
  else if (doc.arxivId?.trim()) parts.push(`arXiv:${doc.arxivId.trim()}`);
  return parts.join(" ");
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to textarea copy below (WebKitGTK).
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
