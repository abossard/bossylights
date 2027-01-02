/**
 * The context of `canvas`, empty and in its first state, for a picture of `width` x `height` pixels. The canvas gets its size only when it
 * changes: each new size makes a new bitmap, and a picture that follows the light is drawn 40 times each second.
 */
export function emptyCanvas(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D {
  const context = canvas.getContext("2d")!;
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  else context.reset();
  return context;
}
