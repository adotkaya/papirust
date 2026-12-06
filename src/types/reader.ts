export type ReaderSurface = "match" | "papyrus" | "sepia" | "obsidian";
export type PdfViewMode = "continuous" | "single" | "two-page";
export type PdfZoomMode = "fit-width" | "fit-page" | "custom";
export type EpubFontFamily = "serif" | "sans" | "mono";

export interface OutlineItem {
  id: string;
  title: string;
  page?: number;
  spineIndex?: number;
  href?: string;
  children: OutlineItem[];
}

export interface BookmarkItem {
  id: string;
  documentId: string;
  pageNumber: number | null;
  locationJson: string;
  label: string;
  createdAt: string;
}

export interface EpubSpineItem {
  index: number;
  id: string;
  href: string;
  title: string;
}

export interface EpubTocItem {
  title: string;
  href: string;
  spineIndex: number | null;
  children: EpubTocItem[];
}

export interface EpubManifest {
  spine: EpubSpineItem[];
  toc: EpubTocItem[];
}

export interface EpubChapter {
  spineIndex: number;
  title: string;
  html: string;
}

export interface JumpPoint {
  page?: number;
  spineIndex?: number;
  scrollRatio?: number;
  label: string;
}

export interface SavedLocation {
  page?: number;
  spineIndex?: number;
  scrollRatio?: number;
}
