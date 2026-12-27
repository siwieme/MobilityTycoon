export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Small seedable generator (mulberry32) whose state is one number, so it can live in the save. */
export class Rng {
  constructor(public s: number) {}
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  pick<T>(a: readonly T[]): T {
    return a[Math.floor(this.next() * a.length)];
  }
}

export class MinHeap<T> {
  private v: T[] = [];
  private p: number[] = [];
  get size() {
    return this.v.length;
  }
  get top(): number {
    return this.p.length ? this.p[0] : Infinity;
  }
  clear() {
    this.v.length = this.p.length = 0;
  }
  push(x: T, pri: number) {
    let i = this.v.length;
    this.v.push(x);
    this.p.push(pri);
    while (i > 0) {
      const q = (i - 1) >> 1;
      if (this.p[q] <= pri) break;
      this.v[i] = this.v[q];
      this.p[i] = this.p[q];
      i = q;
    }
    this.v[i] = x;
    this.p[i] = pri;
  }
  pop(): T | undefined {
    const n = this.v.length;
    if (!n) return undefined;
    const out = this.v[0];
    const x = this.v.pop()!;
    const pri = this.p.pop()!;
    if (n > 1) {
      let i = 0;
      const m = n - 1;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= m) break;
        if (c + 1 < m && this.p[c + 1] < this.p[c]) c++;
        if (this.p[c] >= pri) break;
        this.v[i] = this.v[c];
        this.p[i] = this.p[c];
        i = c;
      }
      this.v[i] = x;
      this.p[i] = pri;
    }
    return out;
  }
}
