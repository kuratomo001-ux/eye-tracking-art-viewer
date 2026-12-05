// 領域(AOI)の定義に依らない視線の指標。作品の種類が違うと領域の数や面積が違い、
// 「注目した領域の数」を作品の間で比べられないので、領域に依らない指標も出す。
// サンプルは { t, x, y }(ms、画面上のpx)。

// 視線の散らばり: 重心からの距離の二乗平均平方根(px)。小さいほど一か所に集中している。
export function dispersion(samples) {
  if (samples.length === 0) return null;
  const mx = samples.reduce((s, p) => s + p.x, 0) / samples.length;
  const my = samples.reduce((s, p) => s + p.y, 0) / samples.length;
  const v = samples.reduce((s, p) => s + (p.x - mx) ** 2 + (p.y - my) ** 2, 0) / samples.length;
  return Math.sqrt(v);
}

// 視線の移動距離(px): 時間をbinMsごとに区切って平均位置を求め、その間の距離を足す。
// ウェブカメラ視線は細かく揺れるので、サンプルをそのまま足すと揺れの分だけ長くなる。区切ることで抑える。
export function pathLength(samples, binMs = 100) {
  if (samples.length === 0) return null;
  const bins = new Map();
  for (const p of samples) {
    const k = Math.floor(p.t / binMs);
    const b = bins.get(k) ?? { x: 0, y: 0, n: 0 };
    b.x += p.x;
    b.y += p.y;
    b.n += 1;
    bins.set(k, b);
  }
  const pts = [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => [b.x / b.n, b.y / b.n]);
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return total;
}

// 作品の中心からの平均距離(作品の幅を1とした値)。u,vは作品の左上を原点にした0〜1の位置。
export function meanCenterDistance(samples, aspect) {
  const inside = samples.filter((s) => s.u >= 0 && s.u <= 1 && s.v >= 0 && s.v <= 1);
  if (inside.length === 0) return null;
  const sum = inside.reduce((acc, s) => acc + Math.hypot(s.u - 0.5, (s.v - 0.5) / aspect), 0);
  return sum / inside.length;
}

// 画面上の距離(px)を視角(度)に直す。viewing: { distanceCm, screenWidthCm, screenWidthPx }。
// 視聴距離や画面サイズが分からなければnull。小さな角度なので、画面の中央付近の近似で足りる。
export function pxToDegrees(px, viewing) {
  if (px === null || !viewing?.distanceCm || !viewing?.screenWidthCm || !viewing?.screenWidthPx) return null;
  const cm = (px / viewing.screenWidthPx) * viewing.screenWidthCm;
  return (2 * Math.atan(cm / (2 * viewing.distanceCm)) * 180) / Math.PI;
}

// 鑑賞時間のうち、領域の滞在時間に数えられる時間の割合(0〜1)。
// aoi.jsの滞在時間は、次のサンプルまでの間隔を、maxGapMsを上限にして足す。
// 記録が細かく取れていれば、ほぼ1になる。顔が外れるなどで長く途切れると、その分が減る。
// 記録の頻度(Hz)が低くても、間隔がmaxGapMs以内なら、1になる。
export function creditedShare(samples, elapsedMs, maxGapMs = 200) {
  if (!(elapsedMs > 0)) return null;
  if (samples.length < 2) return 0;
  let credited = 0;
  for (let i = 0; i + 1 < samples.length; i++) credited += Math.min(samples[i + 1].t - samples[i].t, maxGapMs);
  return Math.min(1, credited / elapsedMs);
}


// ---- 較正の直後の「確認の点」で測ったずれ ----
// points: [{ x, y, samples: [{ t, x, y }] }](x, y は印の中心、tは印を出してからのms)。
// 各点で、最初のskipMsを除いた視線の中央値と、印の位置との差を求め、全点で平均する。
// 戻り値の dx, dy は「視線に足すと印に近づく量」(印 − 視線)。error は補正前の、点ごとの距離の平均(精度の目安)。
export function validationOffset(points, { skipMs = 1000 } = {}) {
  const median = (a) => {
    const v = [...a].sort((p, q) => p - q);
    const m = Math.floor(v.length / 2);
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  };
  const per = (points ?? [])
    .map((p) => {
      const use = p.samples.filter((s) => s.t >= skipMs);
      if (!use.length) return null;
      return { dx: p.x - median(use.map((s) => s.x)), dy: p.y - median(use.map((s) => s.y)) };
    })
    .filter(Boolean);
  if (!per.length) return null;
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  return {
    dx: mean(per.map((p) => p.dx)),
    dy: mean(per.map((p) => p.dy)),
    error: mean(per.map((p) => Math.hypot(p.dx, p.dy))),
    points: per.length,
  };
}

// ずれ(dx, dy)を視線に足したサンプルを返す。作品の中の位置(u, v)も、表示位置から計算し直す。
// display: { leftPx, topPx, widthPx, heightPx }。平行なずれだけを直す。
export function applyOffset(samples, offset, display) {
  return samples.map((s) => {
    const x = s.x + offset.dx;
    const y = s.y + offset.dy;
    return { ...s, x, y, u: (x - display.leftPx) / display.widthPx, v: (y - display.topPx) / display.heightPx };
  });
}
