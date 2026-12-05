import { useState } from "react";
import { CALIBRATION_POINTS, CLICKS_PER_POINT } from "../lib/calibrationPlan.js";

// 点の位置とクリック回数は src/lib/calibrationPlan.js にある(保存データにも記録するため)。
// 3x3の9点(四隅・各辺の中央・中央)。各点を見ながら規定回数クリックしてもらうことで、
// WebGazerの視線推定モデルに「この座標を見ているときの目の特徴」を教える。
// 履歴: 9点x5回(45クリック)→5点x3回(15クリック)→9点x3回(27クリック、2026-12-05)。
const POINTS = CALIBRATION_POINTS;

export default function CalibrationScreen({ onCalibrate, onComplete }) {
  const [counts, setCounts] = useState(() => POINTS.map(() => 0));

  const handleClick = (index, event) => {
    if (counts[index] >= CLICKS_PER_POINT) return;
    onCalibrate(event.clientX, event.clientY);
    setCounts((prev) => {
      const next = [...prev];
      next[index] += 1;
      return next;
    });
  };

  const allDone = counts.every((c) => c >= CLICKS_PER_POINT);

  return (
    <div className="calibration">
      <p className="calibration__instructions">
        各点を見つめながら、{CLICKS_PER_POINT}回クリックしてください。
      </p>

      {POINTS.map(([xPct, yPct], i) => {
        const done = counts[i] >= CLICKS_PER_POINT;
        return (
          <button
            key={i}
            type="button"
            className="calibration__dot"
            style={{ left: `${xPct}%`, top: `${yPct}%` }}
            disabled={done}
            onClick={(event) => handleClick(i, event)}
            aria-label={`キャリブレーション点 ${i + 1}`}
          >
            {done ? "✓" : CLICKS_PER_POINT - counts[i]}
          </button>
        );
      })}

      {allDone && (
        <button type="button" className="calibration__done" onClick={onComplete}>
          較正完了 → 鑑賞をはじめる
        </button>
      )}
    </div>
  );
}
