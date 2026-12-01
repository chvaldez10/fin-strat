import { useLayoutEffect, useRef } from "react";
import { Background, BackgroundVariant, useStoreApi } from "@xyflow/react";
import { CANVAS_GRID_SIZE } from "./canvas-grid";
import styles from "./canvas-grid-background.module.css";

function DotGrid() {
  const store = useStoreApi();
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const layer = grid.current;
    if (!layer) return;
    let transform = store.getState().transform;
    let lastZoom: number | undefined;
    const update = () => {
      const [x, y, zoom] = transform;
      const step = CANVAS_GRID_SIZE * zoom;
      if (zoom !== lastZoom) {
        layer.style.setProperty("--grid-step", `${step}px`);
        layer.style.setProperty("--grid-dot-radius", `${0.625 * zoom}px`);
        lastZoom = zoom;
      }
      // A whole repeat can wrap offscreen, so panning only translates the grid layer.
      const offsetX = (((x % step) + step) % step) - step;
      const offsetY = (((y % step) + step) % step) - step;
      layer.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`;
    };
    update();
    return store.subscribe((state) => {
      if (state.transform === transform) return;
      transform = state.transform;
      update();
    });
  }, [store]);
  return (
    <div
      aria-hidden="true"
      className="react-flow__background absolute inset-0 overflow-hidden"
      data-testid="rf__background"
    >
      <div ref={grid} className={styles.dots} />
    </div>
  );
}

export function CanvasGridBackground({
  variant = BackgroundVariant.Lines,
}: Readonly<{ variant?: BackgroundVariant }>) {
  if (variant === BackgroundVariant.Dots) return <DotGrid />;
  return (
    <Background
      variant={variant}
      gap={CANVAS_GRID_SIZE}
      size={1.25}
      lineWidth={1}
      color="color-mix(in oklab, var(--foreground) 20%, transparent)"
    />
  );
}
