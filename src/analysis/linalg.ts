/** Small dense linear algebra for the fits (no dependencies). Matrices are row-major Float64Array. */

/**
 * Least squares min |A x − b| by Householder QR with column pivoting
 * (Golub, Van Loan: Matrix Computations, 4th ed., algorithm 5.4.1). Columns
 * that add nothing (|R_kk| below tol · |R_11|) get x = 0. A and b are overwritten.
 */
export function lstsq(A: Float64Array, m: number, n: number, b: Float64Array, tol = 1e-13): Float64Array {
  const perm = Array.from({ length: n }, (_, i) => i);
  const diag = new Float64Array(n);
  let rank = 0;
  let first = 0;
  for (let k = 0; k < Math.min(m, n); k++) {
    // Pivot: the column with the largest remaining norm.
    let best = -1;
    let bestCol = k;
    for (let j = k; j < n; j++) {
      let s = 0;
      for (let i = k; i < m; i++) s += A[i * n + j]! ** 2;
      if (s > best) {
        best = s;
        bestCol = j;
      }
    }
    const norm = Math.sqrt(best);
    if (k === 0) first = norm;
    if (!(norm > tol * first)) break;
    if (bestCol !== k) {
      for (let i = 0; i < m; i++) {
        const t = A[i * n + k]!;
        A[i * n + k] = A[i * n + bestCol]!;
        A[i * n + bestCol] = t;
      }
      const t = perm[k]!;
      perm[k] = perm[bestCol]!;
      perm[bestCol] = t;
    }
    const akk = A[k * n + k]!;
    const alpha = akk > 0 ? -norm : norm;
    const v0 = akk - alpha;
    A[k * n + k] = v0;
    const beta = -1 / (alpha * v0); // 2 / vᵀv
    for (let j = k + 1; j < n; j++) {
      let s = 0;
      for (let i = k; i < m; i++) s += A[i * n + k]! * A[i * n + j]!;
      s *= beta;
      for (let i = k; i < m; i++) A[i * n + j]! -= s * A[i * n + k]!;
    }
    let s = 0;
    for (let i = k; i < m; i++) s += A[i * n + k]! * b[i]!;
    s *= beta;
    for (let i = k; i < m; i++) b[i]! -= s * A[i * n + k]!;
    diag[k] = alpha;
    rank = k + 1;
  }
  const y = new Float64Array(n);
  for (let k = rank - 1; k >= 0; k--) {
    let s = b[k]!;
    for (let j = k + 1; j < rank; j++) s -= A[k * n + j]! * y[j]!;
    y[k] = s / diag[k]!;
  }
  const x = new Float64Array(n);
  for (let k = 0; k < n; k++) x[perm[k]!] = y[k]!;
  return x;
}

/** Solve S x = b for a symmetric positive definite S (Cholesky); null when S is not. */
export function solveSpd(S: Float64Array, n: number, b: Float64Array): Float64Array | null {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = S[i * n + j]!;
      for (let k = 0; k < j; k++) s -= L[i * n + k]! * L[j * n + k]!;
      if (i === j) {
        if (!(s > 0)) return null;
        L[i * n + i] = Math.sqrt(s);
      } else L[i * n + j] = s / L[j * n + j]!;
    }
  }
  const x = Float64Array.from(b);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) x[i]! -= L[i * n + k]! * x[k]!;
    x[i]! /= L[i * n + i]!;
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) x[i]! -= L[k * n + i]! * x[k]!;
    x[i]! /= L[i * n + i]!;
  }
  return x;
}

/** Eigenvalues and eigenvectors (columns of V) of a symmetric matrix: cyclic Jacobi (Golub, Van Loan, section 8.5). */
export function eigSym(S: Float64Array, n: number): { values: Float64Array; V: Float64Array } {
  const A = Float64Array.from(S);
  const V = new Float64Array(n * n);
  for (let i = 0; i < n; i++) V[i * n + i] = 1;
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p * n + q]! ** 2;
    if (off < 1e-30) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = A[p * n + q]!;
        if (Math.abs(apq) < 1e-300) continue;
        const th = (A[q * n + q]! - A[p * n + p]!) / (2 * apq);
        const t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const a = A[k * n + p]!;
          const b = A[k * n + q]!;
          A[k * n + p] = c * a - s * b;
          A[k * n + q] = s * a + c * b;
        }
        for (let k = 0; k < n; k++) {
          const a = A[p * n + k]!;
          const b = A[q * n + k]!;
          A[p * n + k] = c * a - s * b;
          A[q * n + k] = s * a + c * b;
        }
        for (let k = 0; k < n; k++) {
          const a = V[k * n + p]!;
          const b = V[k * n + q]!;
          V[k * n + p] = c * a - s * b;
          V[k * n + q] = s * a + c * b;
        }
      }
    }
  }
  return { values: Float64Array.from({ length: n }, (_, i) => A[i * n + i]!), V };
}

/** Seeded uniform numbers in [0, 1): the same data always give the same fit (mulberry32, public domain, T. Ettinger). */
export function uniform(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
