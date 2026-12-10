export const MIN_GRID_CELL_SIZE = 20;

type ResponsiveGridSizeOptions = {
  width: number;
  height: number;
  top: number;
  bottom: number;
  horizontalPadding: number;
  maxWidth: number;
  heightReserve: number;
  webMaxHeight: number;
  gridSize: number;
  isWeb: boolean;
};

export function responsiveGridSize({
  width,
  height,
  top,
  bottom,
  horizontalPadding,
  maxWidth,
  heightReserve,
  webMaxHeight,
  gridSize,
  isWeb,
}: ResponsiveGridSizeOptions): number {
  const widthLimit = Math.max(0, Math.min(width - horizontalPadding, maxWidth));
  const availableHeight = height - top - bottom - heightReserve;
  if (isWeb && availableHeight < gridSize * MIN_GRID_CELL_SIZE) {
    return Math.max(0, Math.min(widthLimit, webMaxHeight));
  }
  return Math.max(0, Math.min(widthLimit, availableHeight));
}
