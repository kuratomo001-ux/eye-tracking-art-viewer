// 視線を合わせる準備(較正)のあとに、「確認用の点」を見てもらって、推定された視線のずれを測り、補正する。
//
// 点ごとに、見てもらった位置(tx, ty)と、推定された位置(ex, ey。複数サンプルの中央値)が分かる。
// 軸ごとに、推定 = alpha + beta × 見た位置 と直線で表す(見た位置には誤差が無く、誤差があるのは推定のほうなので、
// 見た位置を説明変数にする。逆にすると、ばらつきの分だけ betaが小さく出てしまう)。
//   beta が1より小さい: 推定が中央に縮んで、画面の端まで届かない。
//   alpha が0でない:    全体が、ある向きにずれる。
// 補正は (推定 − alpha) / beta。ウェブカメラ視線のずれは、この「縮み」と「ずれ」が大きいので、
// 4つの数(横と縦の alpha・beta)で直せる分だけを直す。

const BETA_MIN = 0.4;
const BETA_MAX = 2.5;

export const IDENTITY = { x: { alpha: 0, beta: 1 }, y: { alpha: 0, beta: 1 } };

export const median = (values) => {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

// est = alpha + beta × truth を、最小二乗法で当てはめる。
// 見た位置が全部同じ(分散0)なら傾きは決められないので、beta=1にして、ずれだけを直す。
export function fitAxis(truths, ests) {
  const mt = mean(truths);
  const me = mean(ests);
  const varT = truths.reduce((s, v) => s + (v - mt) ** 2, 0);
  let beta = 1;
  if (varT > 1e-9) {
    const cov = truths.reduce((s, v, i) => s + (v - mt) * (ests[i] - me), 0);
    beta = Math.min(BETA_MAX, Math.max(BETA_MIN, cov / varT));
  }
  return { alpha: me - beta * mt, beta };
}

// points: [{ tx, ty, ex, ey }]
export function fitCorrection(points) {
  return {
    x: fitAxis(points.map((p) => p.tx), points.map((p) => p.ex)),
    y: fitAxis(points.map((p) => p.ty), points.map((p) => p.ey)),
  };
}

export function applyCorrection(c, x, y) {
  const k = c ?? IDENTITY;
  return { x: (x - k.x.alpha) / k.x.beta, y: (y - k.y.alpha) / k.y.beta };
}

// 補正したあとの位置と、見た位置との距離の二乗平均平方根(px)。cがnullなら補正前。
export function rmsError(points, c = null) {
  if (points.length === 0) return null;
  const sum = points.reduce((s, p) => {
    const q = applyCorrection(c, p.ex, p.ey);
    return s + (q.x - p.tx) ** 2 + (q.y - p.ty) ** 2;
  }, 0);
  return Math.sqrt(sum / points.length);
}

// 補正後の誤差の見込み。1点ずつ除いて当てはめ、除いた点で誤差を測る(同じ点で当てはめて測ると、よく見えすぎるため)。
export function leaveOneOutRms(points) {
  if (points.length < 4) return null;
  const sum = points.reduce((s, p, i) => {
    const rest = points.filter((_, j) => j !== i);
    const q = applyCorrection(fitCorrection(rest), p.ex, p.ey);
    return s + (q.x - p.tx) ** 2 + (q.y - p.ty) ** 2;
  }, 0);
  return Math.sqrt(sum / points.length);
}

// 確認の結果をまとめる。有効な点(サンプルが足りた点)が少なすぎるときは、補正できない。
export const MIN_VALID_POINTS = 6;
export function evaluate(points) {
  if (points.length < MIN_VALID_POINTS) return { ok: false, validPoints: points.length };
  const correction = fitCorrection(points);
  const beforeRmsPx = rmsError(points, null);
  const afterRmsPx = leaveOneOutRms(points);
  return {
    ok: true,
    validPoints: points.length,
    correction,
    beforeRmsPx,
    afterRmsPx,
    // 補正のほうが誤差が小さい見込みのときだけ、補正を勧める
    recommended: afterRmsPx < beforeRmsPx,
  };
}
