// 較正の点(画面の左上からの割合 %)と、1点あたりのクリック回数。
// 較正画面と、保存データ(meta.calibration)の両方が、ここを見る。
export const CALIBRATION_POINTS = [
  [10, 10], [50, 10], [90, 10],
  [10, 50], [50, 50], [90, 50],
  [10, 90], [50, 90], [90, 90],
];

export const CLICKS_PER_POINT = 3;
