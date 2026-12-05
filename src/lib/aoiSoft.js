// 視線の誤差を考えた、領域(AOI)の集計。細かい領域(目など)を扱うための2つの方法。
//
// 1. ぼかした領域(computeSoftDwell): 視線の点を、誤差の大きさ(σ px)の正規分布でぼかし、
//    各領域に重なった割合だけ、滞在時間を配る。通常の集計は「点が内か外か」の0か1なので、
//    50pxずれると小さな領域から外れて0になるが、ぼかすと、近くにいた分が少し数えられる。
// 2. 距離(computeNearness): 視線から領域までの距離(内側なら0、px)を測り、
//    「領域からr px以内にいた時間の割合」と「平均の距離」を出す。領域どうしは重なってよい。
//
// どちらも、時間の重みは aoi.js の滞在時間と同じ(次のサンプルまでの間隔。maxGapMsで頭打ち)。
// samples: [{ t, x, y }](x, yは画面上のpx)。display: { leftPx, topPx, widthPx, heightPx }。
// aois: src/data/aois.js の領域(polygonは作品の幅・高さに対する0〜1の座標)。
import { classifyPoint } from "./aoi.js";

// 2次元の正規分布(各軸の標準偏差 sigma)を、格子の点と重みで近似する。
// 範囲は ±2.5σ、1軸 n 点。重みの合計は1。nは偶数にする(奇数だと、中心の列が領域の境界にちょうど乗ったとき、片側に寄る)。
export function gaussianOffsets(sigma, n = 10) {
  if (!(sigma > 0)) return [{ dx: 0, dy: 0, w: 1 }];
  const pts = [];
  const step = (5 * sigma) / (n - 1);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const dx = -2.5 * sigma + i * step;
      const dy = -2.5 * sigma + j * step;
      pts.push({ dx, dy, w: Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma)) });
    }
  }
  const total = pts.reduce((s, p) => s + p.w, 0);
  return pts.map((p) => ({ ...p, w: p.w / total }));
}

// 確認の点の誤差(点ごとの距離の平均 px)から、ぼかす大きさσを決める。
// 各軸の標準偏差σの2次元正規分布では、中心からの距離の平均は σ×√(π/2) ≒ 1.25σ なので、その逆。
export const sigmaFromError = (errorPx) => (errorPx > 0 ? errorPx / Math.sqrt(Math.PI / 2) : null);

const weightsOf = (samples, maxGapMs) =>
  samples.map((s, i) => (i + 1 < samples.length ? Math.min(samples[i + 1].t - s.t, maxGapMs) : 0));

// 戻り値: { dwellMs: {領域id: ms}, outsideMs, totalMs }(aoi.js の computeDwell と同じ形)
export function computeSoftDwell(samples, aois, display, sigma, { maxGapMs = 200, n = 10 } = {}) {
  const offsets = gaussianOffsets(sigma, n);
  const dwellMs = Object.fromEntries(aois.map((a) => [a.id, 0]));
  let outsideMs = 0;
  let totalMs = 0;
  const ws = weightsOf(samples, maxGapMs);
  samples.forEach((s, i) => {
    const w = ws[i];
    if (w <= 0) return;
    totalMs += w;
    for (const o of offsets) {
      const id = classifyPoint(
        (s.x + o.dx - display.leftPx) / display.widthPx,
        (s.y + o.dy - display.topPx) / display.heightPx,
        aois,
      );
      if (id === null) outsideMs += w * o.w;
      else dwellMs[id] += w * o.w;
    }
  });
  return { dwellMs, outsideMs, totalMs };
}

// 点(px)から、多角形(0〜1の座標を表示の大きさでpxに直したもの)までの距離。内側なら0。
export function distanceToPolygonPx(x, y, polygon, display) {
  const u = (x - display.leftPx) / display.widthPx;
  const v = (y - display.topPx) / display.heightPx;
  const inside = (() => {
    let c = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, yi] = polygon[i];
      const [xj, yj] = polygon[j];
      if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  })();
  if (inside) return 0;
  let best = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const ax = display.leftPx + polygon[j][0] * display.widthPx;
    const ay = display.topPx + polygon[j][1] * display.heightPx;
    const bx = display.leftPx + polygon[i][0] * display.widthPx;
    const by = display.topPx + polygon[i][1] * display.heightPx;
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const k = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + k * (bx - ax)), y - (ay + k * (by - ay))));
  }
  return best;
}

// 戻り値: { [領域id]: { nearShare(r px以内にいた時間の割合), meanDistancePx(平均の距離) } }
// 「その他」(catchAll)の領域は、作品全体を覆うので計算しない。
export function computeNearness(samples, aois, display, radiusPx, { maxGapMs = 200 } = {}) {
  const ws = weightsOf(samples, maxGapMs);
  const total = ws.reduce((a, b) => a + b, 0);
  const out = {};
  for (const a of aois) {
    if (a.catchAll) continue;
    let near = 0;
    let dist = 0;
    samples.forEach((s, i) => {
      if (ws[i] <= 0) return;
      const d = distanceToPolygonPx(s.x, s.y, a.polygon, display);
      dist += ws[i] * d;
      if (d <= radiusPx) near += ws[i];
    });
    out[a.id] = { nearShare: total > 0 ? near / total : null, meanDistancePx: total > 0 ? dist / total : null };
  }
  return out;
}
