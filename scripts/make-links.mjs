// 参加者に配る実験のリンク(グループA・B・C)を作る。
// 使い方: node scripts/make-links.mjs <Apps ScriptのURL> [合言葉] [factor=info]
//   例: node scripts/make-links.mjs "https://script.google.com/macros/s/xxxx/exec" himitsu
// 合言葉は、Apps Scriptの TOKEN と同じ値にする(付けなくてもよい)。
const [endpoint, token, factor = "info"] = process.argv.slice(2);
if (!endpoint) {
  console.error('使い方: node scripts/make-links.mjs <Apps ScriptのURL> [合言葉] [factor=info]');
  process.exit(1);
}
const BASE = "https://kuratomo001-ux.github.io/eye-tracking-art-viewer/";
for (const [group, letter] of [[1, "A"], [2, "B"], [3, "C"]]) {
  const q = new URLSearchParams({ mode: "experiment", factor, group: String(group), send: endpoint });
  if (token) q.set("k", token);
  console.log(`グループ${letter}: ${BASE}?${q}`);
}
