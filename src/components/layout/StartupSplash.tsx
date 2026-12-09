export function StartupSplash({ exiting }: { exiting: boolean }) {
  return (
    <div
      aria-hidden={exiting}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[var(--bg-canvas)] transition-opacity duration-300 ease-out ${
        exiting ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <div className="flex flex-col items-center gap-3.5">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-lg font-semibold tracking-tight text-[var(--accent)] font-serif-reader shadow-2xs">
          P
        </div>
        <div className="text-sm font-medium tracking-wide text-[var(--text-primary)] font-serif-reader">
          Papirust
        </div>
        <div className="h-0.5 w-28 overflow-hidden rounded-full bg-[var(--border-subtle)]">
          <div className="papirust-boot-bar h-full w-2/5 rounded-full bg-[var(--accent)]" />
        </div>
      </div>
    </div>
  );
}
