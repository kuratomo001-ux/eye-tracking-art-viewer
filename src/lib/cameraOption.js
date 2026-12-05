// Webカメラの解像度の指定。リンクの &cam=480|720|1080 で切り替える(既定は720)。
// 既定を720にした理由(2026-12-05): 同じノートPCで、1080は19〜20Hz、720は42〜46Hz、480は57〜59Hz。
// ずれは720が最も小さく、480は不安定だった(各1回の比較)。
// 解像度を下げると処理が軽くなり、視線の記録の頻度が上がる可能性がある。
// 一方で、目の画像が粗くなって精度が下がるかもしれない。どちらになるかは、実機で確かめる。
export const CAMERA_PRESETS = {
  1080: { width: 1920, height: 1080 },
  720: { width: 1280, height: 720 },
  480: { width: 640, height: 480 },
};
export const DEFAULT_CAMERA_HEIGHT = 720;

// 使える値(480/720/1080)以外や、指定なしは、既定(720)にする。
export function readCameraHeight(search) {
  const raw = new URLSearchParams(search).get("cam");
  return raw !== null && Object.hasOwn(CAMERA_PRESETS, raw) ? Number(raw) : DEFAULT_CAMERA_HEIGHT;
}

// WebGazerに渡すカメラの条件。希望の大きさ(ideal)を決め、最小は640x480とする。
export function cameraConstraints(height) {
  const { width, height: h } = CAMERA_PRESETS[height] ?? CAMERA_PRESETS[DEFAULT_CAMERA_HEIGHT];
  return {
    video: {
      width: { min: 640, ideal: width, max: width },
      height: { min: 480, ideal: h, max: h },
      facingMode: "user",
    },
  };
}
