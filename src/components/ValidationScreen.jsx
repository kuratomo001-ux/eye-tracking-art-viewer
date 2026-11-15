import { useEffect, useState } from "react";
import { median } from "../lib/gazeCorrection.js";

// 較正のあとの「確認用の点」の画面。点を順に表示して、見てもらい、そのときの推定位置を集める。
// 較正の点(四隅と中央)とは別の位置を含めて、端の近くでの縮みも測れるようにしてある。
// 点の位置は画面(表示領域)に対する割合。クリックは不要で、点を見つめるだけでよい。
export const VALIDATION_POINTS = [
  [50, 50], [15, 15], [85, 15], [85, 85], [15, 85], [50, 15], [85, 50], [50, 85], [15, 50],
];
const SETTLE_MS = 900; // 点が出てから、目が点に移るまでの間は、集めない
const COLLECT_MS = 1300;
export const MIN_SAMPLES = 8; // これ未満の点は、視線が取れなかったとみなして使わない

export default function ValidationScreen({ tracker, onComplete }) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const timers = [];
    const points = [];
    const xs = [];
    const ys = [];
    let collecting = false;

    const onGaze = (event) => {
      if (!collecting) return;
      xs.push(event.detail.x);
      ys.push(event.detail.y);
    };
    tracker.addEventListener("gaze", onGaze);

    const step = (i) => {
      if (cancelled) return;
      if (i >= VALIDATION_POINTS.length) {
        tracker.removeEventListener("gaze", onGaze);
        onComplete(points);
        return;
      }
      setIndex(i);
      xs.length = 0;
      ys.length = 0;
      timers.push(
        setTimeout(() => {
          collecting = true;
          timers.push(
            setTimeout(() => {
              collecting = false;
              const [px, py] = VALIDATION_POINTS[i];
              points.push({
                tx: (px / 100) * window.innerWidth,
                ty: (py / 100) * window.innerHeight,
                n: xs.length,
                ex: median(xs),
                ey: median(ys),
              });
              step(i + 1);
            }, COLLECT_MS),
          );
        }, SETTLE_MS),
      );
    };
    step(0);

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      tracker.removeEventListener("gaze", onGaze);
    };
    // 画面を出している間だけ動かす。onCompleteなどが変わっても、測り直さない。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [px, py] = VALIDATION_POINTS[Math.min(index, VALIDATION_POINTS.length - 1)];
  return (
    <div className="validation">
      <p className="validation__text">
        光る点を見つめてください（{index + 1} / {VALIDATION_POINTS.length}）。クリックは不要です。
      </p>
      <div className="validation__dot" style={{ left: `${px}%`, top: `${py}%` }} />
    </div>
  );
}
