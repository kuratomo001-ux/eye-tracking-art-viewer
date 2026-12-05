// 【一時的】誘導表示(&guide=1)で取ったJSONから、計測のずれを確かめる。
// 印が出ていた区間ごとに、最初のskipMs(視線が移る途中)を除き、
//   - 狙った領域に入っていたサンプルの割合
//   - 印の位置からのずれ(中央値。横・縦・距離、px)
// を、補正なし・補正あり(作品の前の「＋」でのずれを差し引く)の両方で出す。
// 使い方: node scripts/check-guided.mjs <JSONファイル...> [--skip=1000]
import fs from "node:fs";
import { AOIS_BY_ART } from "../src/data/aois.js";
import { classifyPoint } from "../src/lib/aoi.js";
import { fixationOffset, shiftSamples } from "../src/lib/gazeMetrics.js";

const args = process.argv.slice(2);
const skipMs = Number(args.find((a) => a.startsWith("--skip="))?.slice(7) ?? 1000);
const files = args.filter((a) => !a.startsWith("--"));
if (!files.length) {
  console.error("使い方: node scripts/check-guided.mjs <JSONファイル...> [--skip=1000]");
  process.exit(1);
}
const median = (a) => {
  if (!a.length) return null;
  const v = [...a].sort((p, q) => p - q);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const f0 = (v) => (v == null ? "—" : v.toFixed(0).padStart(5));
const pc = (v) => (v == null ? "—" : `${(v * 100).toFixed(0)}%`.padStart(4));

for (const file of files) {
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  console.log(`\n# ${file.split(/[\\/]/).pop()}  (各区間の最初の${skipMs}msを除く)`);
  const all = { raw: [], cor: [] };
  for (const t of d.trials) {
    if (!t.guide) {
      console.log(`  ${t.art}: 誘導表示の記録がない(&guide=1で取ったファイルではない)`);
      continue;
    }
    const aois = AOIS_BY_ART[t.art];
    const dsp = t.display;
    const drift = t.fixation?.samples?.length ? fixationOffset(t.fixation.samples, { x: t.fixation.centerX, y: t.fixation.centerY }) : null;
    const versions = { raw: t.samples, cor: drift ? shiftSamples(t.samples, drift, dsp) : null };
    console.log(`\n## ${t.art}（${Object.values(t.condition ?? {}).join("/")}）「＋」でのずれ: ${drift ? `横${f0(drift.dx)} 縦${f0(drift.dy)}` : "記録なし"}`);
    console.log("  区間  見る場所              | 補正なし: 領域内  横    縦   距離 | 補正あり: 領域内  横    縦   距離");
    t.guide.targets.forEach((g, i) => {
      const from = i * t.guide.stepMs + skipMs;
      const to = (i + 1) * t.guide.stepMs;
      const tx = dsp.leftPx + g.u * dsp.widthPx;
      const ty = dsp.topPx + g.v * dsp.heightPx;
      const cells = ["raw", "cor"].map((k) => {
        const s = versions[k]?.filter((p) => p.t >= from && p.t < to);
        if (!s?.length) return "        —                  ";
        const hit = s.filter((p) => classifyPoint(p.u, p.v, aois) === g.id).length / s.length;
        const dx = median(s.map((p) => p.x - tx));
        const dy = median(s.map((p) => p.y - ty));
        all[k].push({ hit, dist: Math.hypot(dx, dy) });
        return `${pc(hit)} ${f0(dx)} ${f0(dy)} ${f0(Math.hypot(dx, dy))}`;
      });
      console.log(`  ${String(i + 1).padStart(2)}    ${g.label.padEnd(12, "　")} |          ${cells[0]} |          ${cells[1]}`);
    });
  }
  for (const [k, name] of [["raw", "補正なし"], ["cor", "補正あり"]]) {
    if (!all[k].length) continue;
    const hit = all[k].reduce((a, b) => a + b.hit, 0) / all[k].length;
    console.log(`  全体（${name}）: 狙った領域に入った割合の平均 ${pc(hit)}、ずれの距離の中央値 ${f0(median(all[k].map((x) => x.dist)))}px（${all[k].length}区間）`);
  }
}
