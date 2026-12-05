// 細かい領域(目など)のための集計: 視線から領域までの距離。
// 通常の集計は「視線の点が領域の内か外か」の0か1なので、数十pxずれると小さな領域から外れて0になる。
// ここでは、視線から領域までの距離(内側なら0、px)を測り、「領域からr px以内にいた時間の割合」と
// 「平均の距離」を出す。領域どうしは重なってよい(合計は100%にならない)。
// 時間の重みは aoi.js の滞在時間と同じ(次のサンプルまでの間隔。maxGapMsで頭打ち)。
// samples: [{ t, x, y }](x, yは画面上のpx)。display: { leftPx, topPx, widthPx, heightPx }。
// aois: src/data/aois.js の領域(polygonは作品の幅・高さに対する0〜1の座標)。
// (視線の点を誤差の大きさでぼかして数える方法も試したが、正しく中にあった点まで外へ散らし、
//  誘導表示の評価で改善しなかったため、2026-12-05に外した)

const weightsOf = (samples, maxGapMs) =>
  samples.map((s, i) => (i + 1 < samples.length ? Math.min(samples[i + 1].t - s.t, maxGapMs) : 0));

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
