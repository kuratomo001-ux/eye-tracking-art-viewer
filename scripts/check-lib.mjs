// 実験モードの計算(割り当て・視線の指標)を、答えが手で分かる例で確かめるスクリプト。
// 使い方: node scripts/check-lib.mjs  (依存なし。失敗すると例外で止まる)
import assert from "node:assert/strict";
import { buildPlan, displayFor } from "../src/lib/experimentPlan.js";
import { applyOffset, creditedShare, validationOffset, dispersion, meanCenterDistance, pathLength, pxToDegrees } from "../src/lib/gazeMetrics.js";
import { cameraConstraints, readCameraHeight } from "../src/lib/cameraOption.js";
import { buildSubmission, deviceInfo, newParticipantId, newSubmissionId, readOnlineParams, sendSubmission } from "../src/lib/onlineCollection.js";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≒ ${b}`);
const ARTS = ["bedroom", "wheat", "portrait"];

// ---- 割り当て: 3作品×3条件を3グループで回すと、どの絵もどの条件・どの順番も1回ずつ ----
for (const factor of ["color", "size", "info"]) {
  const seenLevel = Object.fromEntries(ARTS.map((a) => [a, new Set()]));
  const seenPosition = Object.fromEntries(ARTS.map((a) => [a, new Set()]));
  for (let group = 0; group < 3; group++) {
    const plan = buildPlan({ factor, group, arts: ARTS });
    assert.equal(plan.length, 3);
    assert.deepEqual([...plan.map((t) => t.art)].sort(), [...ARTS].sort(), "1人が同じ絵を見るのは1回");
    for (const t of plan) {
      seenLevel[t.art].add(t.level);
      seenPosition[t.art].add(t.position);
    }
  }
  for (const art of ARTS) {
    assert.equal(seenLevel[art].size, 3, `${factor}: ${art} がすべての条件を見る`);
    assert.equal(seenPosition[art].size, 3, `${factor}: ${art} がすべての順番に来る`);
  }
}
// グループ0は基準の並び、グループ1は1つ回転。
assert.deepEqual(buildPlan({ factor: "color", group: 0, arts: ARTS }).map((t) => [t.art, t.level]), [
  ["bedroom", "color"], ["wheat", "muted"], ["portrait", "mono"],
]);
assert.deepEqual(buildPlan({ factor: "color", group: 1, arts: ARTS }).map((t) => [t.art, t.level]), [
  ["wheat", "mono"], ["portrait", "color"], ["bedroom", "muted"],
]);
// 変えない要因は既定の条件のまま。
assert.deepEqual(buildPlan({ factor: "color", group: 0, arts: ARTS })[1].condition, { color: "muted", size: "large", info: "original" });
// 情報量の実験: 元の絵・モノクロ・べた塗り。モノクロは元の絵にCSSのモノクロをかけ、べた塗りは別の画像を使う。
assert.deepEqual(buildPlan({ factor: "info", group: 0, arts: ARTS }).map((t) => [t.art, t.level]), [
  ["bedroom", "original"], ["wheat", "mono"], ["portrait", "flat"],
]);
assert.deepEqual(displayFor({ color: "color", size: "large", info: "original" }), { useFlat: false, filter: "none" });
assert.deepEqual(displayFor({ color: "color", size: "large", info: "mono" }), { useFlat: false, filter: "grayscale(1)" });
assert.deepEqual(displayFor({ color: "color", size: "large", info: "flat" }), { useFlat: true, filter: "none" });
assert.deepEqual(displayFor({ color: "muted", size: "large", info: "original" }), { useFlat: false, filter: "saturate(0.35)" });
assert.throws(() => buildPlan({ factor: "nope", group: 0, arts: ARTS }));

// ---- 散らばり: (0,0)と(2,0)の重心は(1,0)で、どちらも距離1 ----
near(dispersion([{ x: 0, y: 0 }, { x: 2, y: 0 }]), 1);
assert.equal(dispersion([]), null);

// ---- 移動距離: 100msごとの平均。t=0→x0、100→30、250→30、400→70 で 30+0+40=70 ----
near(pathLength([{ t: 0, x: 0, y: 0 }, { t: 100, x: 30, y: 0 }, { t: 250, x: 30, y: 0 }, { t: 400, x: 70, y: 0 }]), 70);
// 同じ区切りの中の揺れは平均されて消える(x=-10と+10の平均は0)。
near(pathLength([{ t: 0, x: -10, y: 0 }, { t: 50, x: 10, y: 0 }, { t: 100, x: 40, y: 0 }]), 40);
assert.equal(pathLength([]), null);

// ---- 中心からの平均距離(作品の外は除く) ----
near(meanCenterDistance([{ u: 0.5, v: 0.5 }, { u: 1, v: 0.5 }, { u: 2, v: 2 }], 1), 0.25);
near(meanCenterDistance([{ u: 0.5, v: 1 }], 2), 0.25); // 縦は幅を1とした単位に直す
assert.equal(meanCenterDistance([{ u: -1, v: 0 }], 1), null);

// ---- 視角: 60cmの距離、幅30cm・1500pxの画面で150px = 3cm → 2*atan(3/120) ≒ 2.8645° ----
near(pxToDegrees(150, { distanceCm: 60, screenWidthCm: 30, screenWidthPx: 1500 }), 2.8645, 1e-3);
assert.equal(pxToDegrees(150, { distanceCm: 0, screenWidthCm: 30, screenWidthPx: 1500 }), null);
assert.equal(pxToDegrees(null, { distanceCm: 60, screenWidthCm: 30, screenWidthPx: 1500 }), null);

// ---- オンライン収集 ----
const GAS = "https://script.google.com/macros/s/AKfycbxxxxxxxx/exec";
assert.deepEqual(readOnlineParams(`?mode=experiment&factor=info&group=2&send=${encodeURIComponent(GAS)}&k=abc`), { endpoint: GAS, invalid: false, token: "abc", group: 2 });
assert.deepEqual(readOnlineParams("?mode=experiment&factor=info"), { endpoint: null, invalid: false, token: null, group: null });
// 送信先は、GoogleのApps Scriptか、自分のパソコン(localhost)だけ。リンクを書き換えて、別の場所へ送らせない。
assert.equal(readOnlineParams("?send=" + encodeURIComponent("https://evil.example.com/collect")).endpoint, null);
assert.equal(readOnlineParams("?send=" + encodeURIComponent("https://evil.example.com/collect")).invalid, true);
assert.equal(readOnlineParams("?send=" + encodeURIComponent("https://script.google.com.evil.example/x")).endpoint, null, "ドメインのなりすましを通さない");
assert.equal(readOnlineParams("?send=" + encodeURIComponent("http://localhost:8787/")).endpoint, "http://localhost:8787/");
assert.equal(readOnlineParams("?group=4").group, null);
assert.equal(readOnlineParams("?group=3").group, 3);
assert.match(newParticipantId(), /^O[0-9A-F]{6}$/);
assert.notEqual(newSubmissionId(), newSubmissionId());
const dev = deviceInfo({ screen: { width: 1920, height: 1080 } }, { userAgent: "UA", platform: "P", language: "ja", hardwareConcurrency: 8 });
assert.deepEqual(dev, { userAgent: "UA", platform: "P", language: "ja", screenWidth: 1920, screenHeight: 1080, hardwareConcurrency: 8 });
assert.deepEqual(JSON.parse(buildSubmission({ a: 1 }, { submissionId: "id1", token: "t" })), { submissionId: "id1", token: "t", data: { a: 1 } });
const fakeRes = (obj, status = 200) => async () => ({ status, json: async () => obj });
assert.deepEqual(await sendSubmission("x", "b", { fetchFn: fakeRes({ ok: true }) }), { ok: true });
assert.equal((await sendSubmission("x", "b", { fetchFn: fakeRes({ ok: false, error: "token" }) })).ok, false);
assert.equal((await sendSubmission("x", "b", { fetchFn: async () => { throw new TypeError("Failed to fetch"); } })).ok, false);
assert.equal((await sendSubmission("x", "b", { fetchFn: async () => ({ status: 200, json: async () => { throw new SyntaxError("not json"); } }) })).ok, false, "返事が読めなければ、成功とはしない");

// 記録される時間の割合: 100ms間隔で3秒 → 1。頻度が5Hz(200ms間隔)でも 1。2秒の途切れが1回あれば、その分が減る。
near(creditedShare(Array.from({ length: 31 }, (_, i) => ({ t: i * 100 })), 3000), 1);
near(creditedShare(Array.from({ length: 16 }, (_, i) => ({ t: i * 200 })), 3000), 1);
near(creditedShare([{ t: 0 }, { t: 100 }, { t: 2100 }, { t: 2200 }], 3000), (100 + 200 + 100) / 3000);
assert.equal(creditedShare([], 3000), 0);
assert.equal(creditedShare([{ t: 0 }, { t: 100 }], 0), null);

// カメラの指定: 480/720/1080だけ受け付け、それ以外は既定の720
assert.equal(readCameraHeight(""), 720);
assert.equal(readCameraHeight("?cam=1080"), 1080);
assert.equal(readCameraHeight("?cam=720"), 720);
assert.equal(readCameraHeight("?mode=experiment&cam=480"), 480);
assert.equal(readCameraHeight("?cam=999"), 720);
assert.equal(readCameraHeight("?cam=constructor"), 720);
assert.deepEqual(cameraConstraints(720).video.width, { min: 640, ideal: 1280, max: 1280 });
assert.deepEqual(cameraConstraints(480).video.height, { min: 480, ideal: 480, max: 480 });
assert.deepEqual(cameraConstraints(1080).video.width, { min: 640, ideal: 1920, max: 1920 });


// 確認の点のずれ: 各点の最初の1秒を除いた中央値と、印との差を、全点で平均する
{
  const pts = [
    { x: 100, y: 100, samples: [{ t: 200, x: 0, y: 0 }, { t: 1200, x: 80, y: 70 }, { t: 1500, x: 80, y: 70 }, { t: 2000, x: 999, y: 70 }] },
    { x: 500, y: 300, samples: [{ t: 1100, x: 470, y: 260 }, { t: 1800, x: 470, y: 260 }] },
  ];
  const o = validationOffset(pts);
  near(o.dx, (20 + 30) / 2); near(o.dy, (30 + 40) / 2); near(o.error, (Math.hypot(20, 30) + 50) / 2); assert.equal(o.points, 2);
  assert.equal(validationOffset([{ x: 0, y: 0, samples: [{ t: 100, x: 1, y: 1 }] }]), null);
  assert.equal(validationOffset(undefined), null);
  const sh = applyOffset([{ t: 0, x: 400, y: 220 }], { dx: 100, dy: 80 }, { leftPx: 0, topPx: 0, widthPx: 1000, heightPx: 600 });
  near(sh[0].x, 500); near(sh[0].y, 300); near(sh[0].u, 0.5); near(sh[0].v, 0.5);
}

// ぼかした領域と距離(aoiSoft.js)。表示は 1000x1000px、作品の左上が画面の(0,0)。
{
  const { gaussianOffsets, sigmaFromError, computeSoftDwell, distanceToPolygonPx, computeNearness } = await import("../src/lib/aoiSoft.js");
  const disp = { leftPx: 0, topPx: 0, widthPx: 1000, heightPx: 1000 };
  const off = gaussianOffsets(30);
  near(off.reduce((s, o) => s + o.w, 0), 1);
  assert.deepEqual(gaussianOffsets(0), [{ dx: 0, dy: 0, w: 1 }]);
  near(sigmaFromError(Math.sqrt(Math.PI / 2) * 40), 40);
  // 左半分(u<0.5)の領域。境界の上の点は、ぼかすと約半分が入る。境界から遠い点は、ほぼ全部が入る
  const left = [{ id: "L", polygon: [[0, 0], [0.5, 0], [0.5, 1], [0, 1]] }];
  const onEdge = [{ t: 0, x: 500, y: 500 }, { t: 100, x: 500, y: 500 }];
  const far = [{ t: 0, x: 200, y: 500 }, { t: 100, x: 200, y: 500 }];
  const a = computeSoftDwell(onEdge, left, disp, 40);
  assert.ok(Math.abs(a.dwellMs.L / a.totalMs - 0.5) < 0.08, "境界の上は約半分");
  const b = computeSoftDwell(far, left, disp, 40);
  assert.ok(b.dwellMs.L / b.totalMs > 0.99, "遠い点はほぼ全部");
  // 距離: 一辺200pxの正方形(400〜600px)。内側は0、右に50px外は50、斜めは角までの距離
  const sq = [[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6]];
  assert.equal(distanceToPolygonPx(500, 500, sq, disp), 0);
  near(distanceToPolygonPx(650, 500, sq, disp), 50);
  near(distanceToPolygonPx(630, 640, sq, disp), 50);
  // 近さ: 半分の時間は内側、半分は80px外 → 50px以内は半分、平均距離は40px
  const nr = computeNearness(
    [{ t: 0, x: 500, y: 500 }, { t: 100, x: 680, y: 500 }, { t: 200, x: 680, y: 500 }],
    [{ id: "S", polygon: sq }, { id: "all", catchAll: true, polygon: [[0, 0], [1, 0], [1, 1], [0, 1]] }],
    disp, 50,
  );
  near(nr.S.nearShare, 0.5); near(nr.S.meanDistancePx, 40); assert.equal(nr.all, undefined);
}

console.log("すべて一致");
