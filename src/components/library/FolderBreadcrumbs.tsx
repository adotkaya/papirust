import { ChevronRight, FolderPlus, Library } from "lucide-react";
import { useLibraryStore } from "../../stores/useLibraryStore";
import { getFolderPath, ROOT_DROP_ID } from "./folderUtils";
import { useIsDropTarget } from "./LibraryDrag";

function Crumb({
  dropId,
  label,
  isCurrent,
  icon,
  onClick,
}: {
  dropId: string;
  label: string;
  isCurrent: boolean;
  icon?: React.ReactNode;
  onClick: () => void;
}) {
  const isDropTarget = useIsDropTarget(dropId);
  return (
    <button
      type="button"
      data-folder-drop={dropId}
      disabled={isCurrent}
      onClick={onClick}
      className={`flex max-w-56 items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${
        isDropTarget
          ? "bg-[var(--accent)]/15 text-[var(--text-primary)] ring-1 ring-[var(--accent)]"
          : isCurrent
            ? "cursor-default font-medium text-[var(--text-primary)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      }`}
    >
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );
}

export function FolderBreadcrumbs({ onNewFolder }: { onNewFolder: () => void }) {
  const folders = useLibraryStore((s) => s.folders);
  const currentFolderId = useLibraryStore((s) => s.currentFolderId);
  const setCurrentFolderId = useLibraryStore((s) => s.setCurrentFolderId);
  const path = getFolderPath(folders, currentFolderId);

  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <nav aria-label="Folder path" className="flex min-w-0 flex-wrap items-center gap-0.5">
        <Crumb
          dropId={ROOT_DROP_ID}
          label="All files"
          isCurrent={currentFolderId === null}
          icon={<Library className="h-3.5 w-3.5 shrink-0" />}
          onClick={() => setCurrentFolderId(null)}
        />
        {path.map((folder, i) => (
          <span key={folder.id} className="flex min-w-0 items-center gap-0.5">
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            <Crumb
              dropId={folder.id}
              label={folder.name}
              isCurrent={i === path.length - 1}
              onClick={() => setCurrentFolderId(folder.id)}
            />
          </span>
        ))}
      </nav>

      <button
        type="button"
        onClick={onNewFolder}
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
      >
        <FolderPlus className="h-3.5 w-3.5" />
        <span>New Folder</span>
      </button>
    </div>
  );
}
