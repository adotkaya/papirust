import { AlertTriangle } from "lucide-react";
import { useLibraryStore } from "../../stores/useLibraryStore";
import { EpubReader } from "./epub/EpubReader";
import { PdfReader } from "./pdf/PdfReader";

export function DocumentReader({
  documentId,
  isActive = true,
}: {
  documentId: string;
  isActive?: boolean;
}) {
  const doc = useLibraryStore((s) =>
    s.documents.find((d) => d.id === documentId),
  );

  if (!doc) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-xs text-[var(--text-muted)]">
        Document not found in library.
      </div>
    );
  }

  if (!doc.fileExists) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <AlertTriangle className="h-6 w-6 text-amber-500" />
        <h3 className="text-sm font-medium text-[var(--text-primary)] font-serif-reader">
          File missing on disk
        </h3>
        <p className="max-w-md text-xs text-[var(--text-secondary)]">
          Papirust could not find <span className="font-mono-metrics">{doc.filePath}</span>.
          If you moved or renamed it, re-import or scan its new folder to relink it automatically.
        </p>
      </div>
    );
  }

  return doc.format === "epub" ? (
    <EpubReader doc={doc} isActive={isActive} />
  ) : (
    <PdfReader doc={doc} isActive={isActive} />
  );
}
