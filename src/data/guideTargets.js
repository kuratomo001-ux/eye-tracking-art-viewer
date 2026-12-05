// 【一時的】精度を確かめるための誘導表示。リンクに &guide=1 を付けたときだけ、鑑賞中に「見る場所」の印を出し、
// GUIDE_STEP_MS ごとに次の場所へ移す。印の位置が正解になるので、計測のずれを確かめられる。本番では使わない。
// u, v は作品の幅・高さに対する割合(0〜1)。idは、その点が入る領域(src/data/aois.js)。
export const GUIDE_STEP_MS = 5000;

export const GUIDE_TARGETS = {
  portrait: [
    { id: "eyes", label: "左右の目の間", u: 0.45, v: 0.38 },
    { id: "backgroundPortrait", label: "左上の背景", u: 0.1, v: 0.12 },
    { id: "clothes", label: "服の下の中央", u: 0.53, v: 0.9 },
    { id: "hair", label: "右の耳", u: 0.8, v: 0.38 },
    { id: "clothes", label: "左下の服", u: 0.15, v: 0.9 },
    { id: "eyes", label: "左右の目の間(2回目)", u: 0.45, v: 0.38 },
  ],
  bedroom: [
    { id: "window", label: "窓", u: 0.32, v: 0.14 },
    { id: "wallPictures", label: "壁の絵", u: 0.65, v: 0.13 },
    { id: "bed", label: "ベッドの掛け布団", u: 0.71, v: 0.56 },
    { id: "floor", label: "手前の床", u: 0.5, v: 0.9 },
    { id: "chairFront", label: "手前の椅子", u: 0.09, v: 0.61 },
    { id: "table", label: "机", u: 0.25, v: 0.44 },
  ],
  wheat: [
    { id: "skyLeft", label: "左上の空", u: 0.15, v: 0.15 },
    { id: "cypress", label: "糸杉の中ほど", u: 0.84, v: 0.41 },
    { id: "grassRight", label: "右下の草", u: 0.88, v: 0.92 },
    { id: "farLand", label: "遠くの山", u: 0.58, v: 0.6 },
    { id: "leftTree", label: "左の手前の木", u: 0.27, v: 0.68 },
    { id: "skyRight", label: "右上の空", u: 0.6, v: 0.15 },
  ],
};

export const readGuide = (search) => new URLSearchParams(search).get("guide") === "1";
