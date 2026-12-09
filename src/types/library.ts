export type DocumentKind = "book" | "paper";
export type DocumentFormat = "pdf" | "epub";
export type DocumentStatus = "unread" | "reading" | "finished" | "archived";
export type LibrarySortBy =
  | "last_opened"
  | "created_at"
  | "title"
  | "progress"
  | "reading_time";

export interface TagItem {
  id: string;
  name: string;
  color: string | null;
  documentCount: number;
}

export interface CollectionItem {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  documentCount: number;
}

export interface DocumentItem {
  id: string;
  filePath: string;
  contentHash: string;
  kind: DocumentKind;
  format: DocumentFormat;
  title: string;
  authors: string;
  year: number | null;
  venue: string | null;
  doi: string | null;
  arxivId: string | null;
  coverPath: string | null;
  pageCount: number;
  wordCount: number;
  status: DocumentStatus;
  progressPct: number;
  lastLocation: string | null;
  totalActiveSeconds: number;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string | null;
  tags: TagItem[];
  collectionIds: string[];
  fileExists: boolean;
  folderId: string | null;
}

export interface FolderItem {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
}

export interface WatchedFolder {
  id: string;
  path: string;
  defaultKind: DocumentKind;
  enabled: boolean;
  createdAt: string;
}

export interface ImportReport {
  imported: number;
  movedRelinked: number;
  skipped: number;
  failed: string[];
}

export interface ImportProgress {
  current: number;
  total: number;
  filename: string;
  imported: number;
  movedRelinked: number;
  skipped: number;
  failed: number;
  done: boolean;
}

export interface LibraryQuery {
  kind?: string;
  status?: string;
  tagId?: string;
  collectionId?: string;
  search?: string;
  sortBy?: LibrarySortBy;
}

export interface DocumentPatch {
  title?: string;
  authors?: string;
  year?: number | null;
  venue?: string | null;
  doi?: string | null;
  arxivId?: string | null;
  kind?: DocumentKind;
  status?: DocumentStatus;
}
