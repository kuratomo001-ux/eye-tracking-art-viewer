import { useEffect, useRef, useState } from "react";
import { VALIDATION_POINTS, VALIDATION_STEP_MS } from "../lib/validationPlan.js";

// 較正の直後の「確認の点」。赤い丸を順に出し、その間の視線を記録して onComplete に渡す。
// 記録: { points: [{ x, y, samples: [{ t, x, y }] }] }。x, y は丸の中心(画面上のpx)、t は丸を出してからのms。
export default function ValidationScreen({ tracker, onComplete }) {
  const [step, setStep] = useState(-1); // -1: 説明, 0..: 点の番号
  const collectedRef = useRef([]); // 見終わった点の記録

  useEffect(() => {
    if (step < 0) return;
    if (step >= VALIDATION_POINTS.length) return;
    const [fx, fy] = VALIDATION_POINTS[step];
    const point = { x: fx * window.innerWidth, y: fy * window.innerHeight, samples: [] };
    const t0 = performance.now();
    const onGaze = (event) => {
      const { x, y, t } = event.detail;
      point.samples.push({ t: t - t0, x, y });
    };
    tracker.addEventListener("gaze", onGaze);
    const timer = setTimeout(() => {
      tracker.removeEventListener("gaze", onGaze);
      collectedRef.current.push(point);
      if (step + 1 >= VALIDATION_POINTS.length) onComplete({ points: collectedRef.current });
      else setStep(step + 1);
    }, VALIDATION_STEP_MS);
    return () => {
      clearTimeout(timer);
      tracker.removeEventListener("gaze", onGaze);
    };
    // onComplete と tracker は、この画面の間は変わらない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  if (step < 0) {
    return (
      <div className="observe">
        <div className="observe__panel">
          <h1>確認</h1>
          <p>
            赤い丸が、画面の{VALIDATION_POINTS.length}か所に、{VALIDATION_STEP_MS / 1000}秒ずつ順に出ます。
            丸が出たら、その中心を見続けてください（約{(VALIDATION_POINTS.length * VALIDATION_STEP_MS) / 1000}秒）。頭は動かさないでください。
          </p>
          <button type="button" onClick={() => setStep(0)}>
            始める
          </button>
        </div>
      </div>
    );
  }
  const [fx, fy] = VALIDATION_POINTS[Math.min(step, VALIDATION_POINTS.length - 1)];
  return (
    <div className="observe">
      <div className="experiment__guideMark" style={{ left: `${fx * 100}%`, top: `${fy * 100}%` }} />
    </div>
  );
}
