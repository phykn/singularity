import type Phaser from 'phaser';

// Draws world-space shapes as pixel art on an untransformed Graphics: positions map to whole
// canvas pixels, circles are midpoint circles, lines are Bresenham runs with a square brush
// and alpha steps in quarters. Line widths are world units, as with Phaser's lineStyle, so a
// width of `n / scale` is n canvas pixels. Each shape sets every pixel once, so additive
// layers do not brighten where a line crosses itself.
export class PixelPen {
  private readonly target: Phaser.GameObjects.Graphics;
  private x = 0;
  private y = 0;
  private scale = 1;
  private fill = { color: 0, alpha: 1 };
  private line = { width: 1, color: 0, alpha: 1 };
  private path: { x: number; y: number }[] = [];
  private cells = new Set<number>();

  constructor(target: Phaser.GameObjects.Graphics) {
    this.target = target;
  }

  // Where world point (0, 0) lands on the canvas and how many canvas pixels a world unit is.
  place(x: number, y: number, scale: number): void {
    this.x = Math.round(x);
    this.y = Math.round(y);
    this.scale = scale;
  }
  clear(): this {
    this.target.clear();
    return this;
  }
  fillStyle(color: number, alpha = 1): this {
    this.fill = { color, alpha };
    return this;
  }
  lineStyle(width: number, color: number, alpha = 1): this {
    this.line = { width, color, alpha };
    return this;
  }

  fillRect(x: number, y: number, width: number, height: number): this {
    if (!this.use(this.fill.color, this.fill.alpha)) return this;
    const left = this.px(x),
      top = this.py(y);
    this.target.fillRect(
      left,
      top,
      Math.max(1, this.px(x + width) - left),
      Math.max(1, this.py(y + height) - top),
    );
    return this;
  }
  fillCircle(x: number, y: number, radius: number): this {
    if (!this.use(this.fill.color, this.fill.alpha)) return this;
    const cx = this.px(x),
      cy = this.py(y),
      r = Math.round(radius * this.scale);
    for (let dy = -r; dy <= r; dy++) {
      const half = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy)));
      this.target.fillRect(cx - half, cy + dy, half * 2 + 1, 1);
    }
    return this;
  }
  strokeCircle(x: number, y: number, radius: number): this {
    if (!this.use(this.line.color, this.line.alpha)) return this;
    const cx = this.px(x),
      cy = this.py(y),
      r = Math.round(radius * this.scale);
    this.cells.clear();
    for (let w = 0; w < this.brush(); w++) this.ring(cx, cy, r + w);
    return this;
  }
  lineBetween(x1: number, y1: number, x2: number, y2: number): this {
    if (!this.use(this.line.color, this.line.alpha)) return this;
    this.cells.clear();
    this.run(this.px(x1), this.py(y1), this.px(x2), this.py(y2));
    return this;
  }
  beginPath(): this {
    this.path = [];
    return this;
  }
  moveTo(x: number, y: number): this {
    this.path = [{ x: this.px(x), y: this.py(y) }];
    return this;
  }
  lineTo(x: number, y: number): this {
    this.path.push({ x: this.px(x), y: this.py(y) });
    return this;
  }
  strokePath(): this {
    if (!this.use(this.line.color, this.line.alpha)) return this;
    this.cells.clear();
    for (let i = 1; i < this.path.length; i++)
      this.run(this.path[i - 1].x, this.path[i - 1].y, this.path[i].x, this.path[i].y);
    return this;
  }

  private px(x: number): number {
    return this.x + Math.round(x * this.scale);
  }
  private py(y: number): number {
    return this.y + Math.round(y * this.scale);
  }
  private brush(): number {
    return Math.max(1, Math.round(this.line.width * this.scale));
  }
  // Sets the color with alpha stepped to a quarter; false when nothing would show.
  private use(color: number, alpha: number): boolean {
    const step = Math.round(Math.min(1, alpha) * 4) / 4;
    if (step <= 0) return false;
    this.target.fillStyle(color, step);
    return true;
  }
  private dot(x: number, y: number): void {
    const key = (y + 4096) * 8192 + x + 4096;
    if (this.cells.has(key)) return;
    this.cells.add(key);
    this.target.fillRect(x, y, 1, 1);
  }
  private stamp(x: number, y: number): void {
    const size = this.brush(),
      from = -Math.floor(size / 2);
    for (let dy = from; dy < from + size; dy++)
      for (let dx = from; dx < from + size; dx++) this.dot(x + dx, y + dy);
  }
  private run(x: number, y: number, toX: number, toY: number): void {
    const dx = Math.abs(toX - x),
      dy = -Math.abs(toY - y),
      sx = x < toX ? 1 : -1,
      sy = y < toY ? 1 : -1;
    let error = dx + dy;
    for (;;) {
      this.stamp(x, y);
      if (x === toX && y === toY) return;
      const twice = error * 2;
      if (twice >= dy) {
        error += dy;
        x += sx;
      }
      if (twice <= dx) {
        error += dx;
        y += sy;
      }
    }
  }
  private ring(cx: number, cy: number, r: number): void {
    if (r <= 0) return this.dot(cx, cy);
    let x = r,
      y = 0,
      err = 1 - r;
    while (x >= y) {
      for (const [dx, dy] of [
        [x, y],
        [y, x],
        [-y, x],
        [-x, y],
        [-x, -y],
        [-y, -x],
        [y, -x],
        [x, -y],
      ])
        this.dot(cx + dx, cy + dy);
      y++;
      if (err < 0) err += 2 * y + 1;
      else err += 2 * (y - --x) + 1;
    }
  }
}
