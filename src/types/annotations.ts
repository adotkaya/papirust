export type HighlightColor = "amber" | "sage" | "sky" | "rose" | "plum";
export type HighlightKind = "text" | "area";

export interface HighlightPreset {
  id: HighlightColor;
  label: string;
  cssVar: string;
  dotHex: string;
}

export const HIGHLIGHT_PRESETS: HighlightPreset[] = [
  { id: "amber", label: "Key Idea", cssVar: "var(--hl-amber)", dotHex: "#D49B26" },
  { id: "sage", label: "Definition", cssVar: "var(--hl-sage)", dotHex: "#5E9468" },
  { id: "sky", label: "Evidence", cssVar: "var(--hl-sky)", dotHex: "#4A86B8" },
  { id: "rose", label: "Question", cssVar: "var(--hl-rose)", dotHex: "#C25C6C" },
  { id: "plum", label: "Reference", cssVar: "var(--hl-plum)", dotHex: "#8E66A8" },
];

export function getHighlightPreset(color: string): HighlightPreset {
  return HIGHLIGHT_PRESETS.find((p) => p.id === color) ?? HIGHLIGHT_PRESETS[0];
}

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfHighlightLocation {
  page: number;
  rects: NormalizedRect[];
}

export interface EpubHighlightLocation {
  spineIndex: number;
  quote: string;
  prefix: string;
  suffix: string;
}

export interface HighlightItem {
  id: string;
  documentId: string;
  color: HighlightColor | string;
  kind: HighlightKind | string;
  pageNumber: number | null;
  locationJson: string;
  quoteText: string;
  noteMd: string;
  createdAt: string;
  updatedAt: string;
}

export interface GlobalHighlightItem extends HighlightItem {
  documentTitle: string;
  documentKind: "book" | "paper" | string;
  documentFormat: "pdf" | "epub" | string;
}

export interface CreateHighlightInput {
  documentId: string;
  color: HighlightColor;
  kind: HighlightKind;
  pageNumber: number | null;
  locationJson: string;
  quoteText: string;
  noteMd: string;
}

export interface UpdateHighlightInput {
  color?: HighlightColor;
  noteMd?: string;
}

export interface NoteLinkTarget {
  documentId: string;
  title: string;
  kind: string;
}

export interface DocumentNote {
  documentId: string;
  contentMd: string;
  updatedAt: string;
  outgoingLinks: NoteLinkTarget[];
  backlinks: NoteLinkTarget[];
}
