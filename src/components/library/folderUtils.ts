import type { DocumentItem, FolderItem } from "../../types/library";

export const ROOT_DROP_ID = "__root__";

/** Ancestor chain from the top-level folder down to `folderId` (inclusive). */
export function getFolderPath(folders: FolderItem[], folderId: string | null): FolderItem[] {
  if (!folderId) return [];
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path: FolderItem[] = [];
  const seen = new Set<string>();
  let cursor = byId.get(folderId);
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    path.unshift(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }
  return path;
}

/** `folderId` plus every folder nested beneath it. */
export function getDescendantFolderIds(folders: FolderItem[], folderId: string): Set<string> {
  const childrenOf = new Map<string | null, string[]>();
  for (const f of folders) {
    const list = childrenOf.get(f.parentId) ?? [];
    list.push(f.id);
    childrenOf.set(f.parentId, list);
  }
  const out = new Set<string>([folderId]);
  const stack = [folderId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    for (const child of childrenOf.get(id) ?? []) {
      if (!out.has(child)) {
        out.add(child);
        stack.push(child);
      }
    }
  }
  return out;
}

export interface FolderTreeRow {
  folder: FolderItem;
  depth: number;
}

/** Depth-first, name-sorted flattening of the folder tree (for pickers). */
export function flattenFolderTree(folders: FolderItem[]): FolderTreeRow[] {
  const childrenOf = new Map<string | null, FolderItem[]>();
  for (const f of folders) {
    const list = childrenOf.get(f.parentId) ?? [];
    list.push(f);
    childrenOf.set(f.parentId, list);
  }
  for (const list of childrenOf.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }
  const rows: FolderTreeRow[] = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const folder of childrenOf.get(parentId) ?? []) {
      rows.push({ folder, depth });
      visit(folder.id, depth + 1);
    }
  };
  visit(null, 0);
  return rows;
}

export interface FolderStats {
  /** Files anywhere inside the folder (recursive). */
  documentCount: number;
  /** Direct sub-folders. */
  subfolderCount: number;
  /** Up to four cover paths for the preview mosaic. */
  coverPaths: string[];
}

export function computeFolderStats(
  folders: FolderItem[],
  documents: DocumentItem[],
): Map<string, FolderStats> {
  const parentOf = new Map(folders.map((f) => [f.id, f.parentId]));
  const stats = new Map<string, FolderStats>();
  for (const f of folders) {
    stats.set(f.id, { documentCount: 0, subfolderCount: 0, coverPaths: [] });
  }
  for (const f of folders) {
    if (f.parentId) {
      const s = stats.get(f.parentId);
      if (s) s.subfolderCount += 1;
    }
  }
  for (const doc of documents) {
    let cursor = doc.folderId;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const s = stats.get(cursor);
      if (!s) break;
      s.documentCount += 1;
      if (doc.coverPath && s.coverPaths.length < 4) s.coverPaths.push(doc.coverPath);
      cursor = parentOf.get(cursor) ?? null;
    }
  }
  return stats;
}

export function nextUntitledFolderName(folders: FolderItem[], parentId: string | null): string {
  const siblings = new Set(
    folders.filter((f) => f.parentId === parentId).map((f) => f.name.toLowerCase()),
  );
  if (!siblings.has("new folder")) return "New Folder";
  let n = 2;
  while (siblings.has(`new folder ${n}`)) n += 1;
  return `New Folder ${n}`;
}
