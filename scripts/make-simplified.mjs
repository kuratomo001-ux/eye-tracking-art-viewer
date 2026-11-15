// 「情報量」の条件用に、色を絞って面ごとに塗りつぶした「べた塗り」の版を作る前処理スクリプト。
//
// 使い方(sharpは実行時にだけ必要なので、package.jsonには入れない):
//   npm install --no-save sharp
//   node scripts/make-simplified.mjs <作品キー...> [--colors=8] [--smooth=13] [--out=<フォルダ>]
// 出力: <フォルダ>/<作品キー>-simple.jpg(同じ寸法のまま、べた塗りにした版。既定のフォルダは public/assets)
//
// 手順:
//   1. メディアンフィルタ(--smooth)で、筆致のような細かい凹凸をならす。
//   2. 色(Lab)をk-means法で --colors 色にまとめる(乱数は固定なので、毎回同じ結果になる)。
//   3. 多数決フィルタで、1〜2画素の小さな点を周りの色に吸収し、面をなめらかにする。
//   4. 各面を、その面の元の色の平均で塗りつぶす。
// 既定の8色・平滑化13は、窓の枠や壁の絵のような小さな物を残しつつ、筆致や点描をべた塗りにできる値として、
// 見比べて選んだ(平滑化を17にすると、小さな物が消える。12〜16色にすると、筆致の筋が残る)。
// 輪郭(大きな色の境目)と、色合いは残るので、「見えにくくなった」のではなく「描き込みが減った」絵になる。
// 情報量の代理として、元画像と変換後の「平均の勾配の大きさ(細かさ)」と
// 「ファイルサイズ(圧縮しにくさ)」を出す。論文には、この値を条件の定義として載せる。
import sharp from "sharp";
import { statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const opt = (name, def) => {
  const a = args.find((x) => x.startsWith(`--${name}=`));
  return a ? a.split("=")[1] : def;
};
const COLORS = Number(opt("colors", 8));
const SMOOTH = Number(opt("smooth", 13));
const OUT_DIR = opt("out", fileURLToPath(new URL("../public/assets", import.meta.url)));
const keys = args.filter((a) => !a.startsWith("--"));
if (keys.length === 0) {
  console.error("使い方: node scripts/make-simplified.mjs <作品キー...> [--colors=8] [--smooth=13] [--out=<フォルダ>]");
  process.exit(1);
}
const asset = (name) => fileURLToPath(new URL(`../public/assets/${name}`, import.meta.url));

// ---- 色空間(sRGB <-> Lab) ----
const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
function toLab(r, g, b) {
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}

// ---- 固定の乱数(同じ入力なら、毎回同じ結果にする) ----
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// k-means法(初期値はk-means++)。全画素は多いので、標本で中心を求めてから、全画素に割り当てる。
function kmeans(lab, k, rand) {
  const n = lab.length / 3;
  const m = Math.min(n, 40000);
  const sample = new Float32Array(m * 3);
  for (let i = 0; i < m; i++) {
    const j = Math.floor(rand() * n);
    sample.set(lab.subarray(j * 3, j * 3 + 3), i * 3);
  }
  const d2 = (a, ai, b, bi) => (a[ai] - b[bi]) ** 2 + (a[ai + 1] - b[bi + 1]) ** 2 + (a[ai + 2] - b[bi + 2]) ** 2;
  const centers = new Float32Array(k * 3);
  centers.set(sample.subarray(0, 3), 0);
  const nearest = new Float32Array(m).fill(Infinity);
  for (let c = 1; c < k; c++) {
    let sum = 0;
    for (let i = 0; i < m; i++) {
      nearest[i] = Math.min(nearest[i], d2(sample, i * 3, centers, (c - 1) * 3));
      sum += nearest[i];
    }
    let target = rand() * sum, pick = m - 1;
    for (let i = 0; i < m; i++) {
      target -= nearest[i];
      if (target <= 0) { pick = i; break; }
    }
    centers.set(sample.subarray(pick * 3, pick * 3 + 3), c * 3);
  }
  for (let iter = 0; iter < 20; iter++) {
    const sums = new Float64Array(k * 3), counts = new Uint32Array(k);
    for (let i = 0; i < m; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = d2(sample, i * 3, centers, c * 3);
        if (d < bd) { bd = d; best = c; }
      }
      counts[best]++;
      for (let t = 0; t < 3; t++) sums[best * 3 + t] += sample[i * 3 + t];
    }
    let moved = 0;
    for (let c = 0; c < k; c++) {
      if (!counts[c]) continue;
      for (let t = 0; t < 3; t++) {
        const v = sums[c * 3 + t] / counts[c];
        moved += Math.abs(v - centers[c * 3 + t]);
        centers[c * 3 + t] = v;
      }
    }
    if (moved < 1e-3) break;
  }
  const labels = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let best = 0, bd = Infinity;
    for (let c = 0; c < k; c++) {
      const d = d2(lab, i * 3, centers, c * 3);
      if (d < bd) { bd = d; best = c; }
    }
    labels[i] = best;
  }
  return labels;
}

// 多数決フィルタ: 各画素を、半径rの窓の中で最も多いラベルに置き換える。
function majority(labels, w, h, k, r, passes) {
  let cur = labels;
  for (let p = 0; p < passes; p++) {
    const next = new Uint8Array(cur.length);
    const cnt = new Uint16Array(k);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        cnt.fill(0);
        for (let dy = -r; dy <= r; dy++) {
          const yy = Math.min(h - 1, Math.max(0, y + dy));
          for (let dx = -r; dx <= r; dx++) cnt[cur[yy * w + Math.min(w - 1, Math.max(0, x + dx))]]++;
        }
        let best = cur[y * w + x];
        for (let c = 0; c < k; c++) if (cnt[c] > cnt[best]) best = c;
        next[y * w + x] = best;
      }
    }
    cur = next;
  }
  return cur;
}

// 輝度の勾配の大きさの平均(0〜255の画素値あたり)。細かい描写ほど大きい。
async function meanGradient(input) {
  const { data, info } = await sharp(input).greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let sum = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      sum += Math.hypot(data[y * w + x + 1] - data[y * w + x - 1], data[(y + 1) * w + x] - data[(y - 1) * w + x]);
    }
  }
  return sum / ((w - 2) * (h - 2));
}

for (const key of keys) {
  const src = asset(`${key}-color.jpg`);
  const dst = `${OUT_DIR}/${key}-simple.jpg`;

  const { data: rgb, info } = await sharp(src).median(SMOOTH).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const n = w * h;
  const lab = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) lab.set(toLab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]), i * 3);

  const k = COLORS;
  const labels = majority(kmeans(lab, k, rng(12345)), w, h, k, 2, 2);

  // 各面を、元の色の平均で塗りつぶす
  const sum = new Float64Array(k * 3), cnt = new Uint32Array(k);
  for (let i = 0; i < n; i++) {
    cnt[labels[i]]++;
    for (let t = 0; t < 3; t++) sum[labels[i] * 3 + t] += rgb[i * 3 + t];
  }
  const out = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    const c = labels[i];
    for (let t = 0; t < 3; t++) out[i * 3 + t] = Math.round(sum[c * 3 + t] / cnt[c]);
  }
  await sharp(out, { raw: { width: w, height: h, channels: 3 } })
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toFile(dst);

  const [g0, g1] = [await meanGradient(src), await meanGradient(dst)];
  const [b0, b1] = [statSync(src).size, statSync(dst).size];
  console.log(
    `${key}（${k}色）: 細かさ ${g0.toFixed(1)} → ${g1.toFixed(1)}（${((g1 / g0) * 100).toFixed(0)}%）、` +
      `ファイルサイズ ${(b0 / 1024).toFixed(0)}KB → ${(b1 / 1024).toFixed(0)}KB（${((b1 / b0) * 100).toFixed(0)}%）`,
  );
}
