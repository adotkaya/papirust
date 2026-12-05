import { useCallback } from "react";

interface ResizeHandleProps {
  side: "left" | "right";
  currentWidth: number;
  onResize: (nextWidth: number, persist?: boolean) => void;
}

export function ResizeHandle({ side, currentWidth, onResize }: ResizeHandleProps) {
  const handleMouseDown = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = currentWidth;
      let latestWidth = startWidth;

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const delta = moveEvent.clientX - startX;
        latestWidth = side === "left" ? startWidth + delta : startWidth - delta;
        onResize(latestWidth, false);
      };

      const handleMouseUp = () => {
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
        onResize(latestWidth, true);
      };

      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
    },
    [currentWidth, onResize, side],
  );

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      onMouseDown={handleMouseDown}
      className="group relative z-10 w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[var(--accent)]/45"
    >
      <div className="absolute inset-y-0 -left-0.5 -right-0.5" />
    </div>
  );
}
