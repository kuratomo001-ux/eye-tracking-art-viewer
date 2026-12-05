import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GazeTracker } from "../lib/gazeTracker.js";
import { computeAttentionTimes, computeDwell, computeVisits, summarizeAttention } from "../lib/aoi.js";
import { dispersion, meanCenterDistance, pathLength, pxToDegrees } from "../lib/gazeMetrics.js";
import { buildPlan, displayFor, FACTORS, SIZE_SCALE } from "../lib/experimentPlan.js";
import { AOIS_BY_ART } from "../data/aois.js";
import { artworkSources } from "../artworks.js";
import CalibrationScreen from "./CalibrationScreen.jsx";
import ValidationScreen from "./ValidationScreen.jsx";
import { VALIDATION_SKIP_MS, VALIDATION_STEP_MS } from "../lib/validationPlan.js";
import { CALIBRATION_POINTS, CLICKS_PER_POINT } from "../lib/calibrationPlan.js";
import { readCameraHeight } from "../lib/cameraOption.js";
import { GUIDE_STEP_MS, GUIDE_TARGETS, readGuide } from "../data/guideTargets.js";
import AoiFigure from "./AoiFigure.jsx";
import { buildSubmission, deviceInfo, newParticipantId, newSubmissionId, readOnlineParams, sendSubmission } from "../lib/onlineCollection.js";

// 実験モード: 絵の見せ方(色・画面サイズ・情報量のどれか1つ)を変えて、人物画・風景画・室内画を
// 順に見てもらい、視線(滞在時間・見る順番・散らばり・移動距離)を記録する。
// 条件(要因)ごとに別の実験として分けてあり、どの要因かは factor で固定する(App.jsxで?factor=から渡す)。
// 「条件を変えると視線は変わるか」を調べるための、仮説検証用の流れ。
// 割り当ての考え方は lib/experimentPlan.js を参照。
const SESSION_ARTS = ["bedroom", "wheat", "portrait"]; // 室内画・風景画・人物画
const DURATION_SEC = 30; // 鑑賞時間は固定。参加者がそれぞれの環境で行うので、選び間違いが起きないようにする
const THRESHOLD_MS = 1000; // 「注目した」の既定。生のサンプルを保存するので、後から変えて集計し直せる
const MIN_VISIT_MS = 200;
const FIXATION_MS = 1500; // 作品を出す前に中央を見てもらい、毎回同じ位置から始める
const FIGURE_WIDTH = 330;
const GROUP_LETTER = { 1: "A", 2: "B", 3: "C" };
const CONSENT_VERSION = "2026-12-02"; // 同意の文面を変えたら、日付を変える(保存データに残る)

const sec = (ms) => (ms / 1000).toFixed(1);
const pct = (v) => `${Math.round(v * 100)}%`;
const levelLabel = (factor, id) => FACTORS[factor].levels.find((l) => l.id === id).label;

export default function ExperimentMode({ factor }) {
  const factorInfo = FACTORS[factor];
  // オンラインの流れ(同意・自動送信)は、リンクに ?send=<送信先> があるときだけ。無ければ、これまでどおり。
  const online = useMemo(() => readOnlineParams(window.location.search), []);
  const isOnline = Boolean(online.endpoint);
  const [phase, setPhase] = useState(isOnline ? "consent" : "setup"); // consent | setup | starting | unavailable | calibrating | validating | ready | fixation | viewing | done
  const [form, setForm] = useState({
    participantId: isOnline ? newParticipantId() : "",
    group: online.group ?? 1,
  });
  const [agreed, setAgreed] = useState(false);
  const consentAtRef = useRef(null);
  const submissionIdRef = useRef(newSubmissionId());
  const [sendStatus, setSendStatus] = useState("idle"); // idle | sending | ok | failed
  const [trialIndex, setTrialIndex] = useState(0);
  const [results, setResults] = useState([]);
  const [aspects, setAspects] = useState({});
  const [showPoints, setShowPoints] = useState(true);

  const trackerRef = useRef(null);
  if (!trackerRef.current) trackerRef.current = new GazeTracker();
  const paintingRef = useRef(null);

  const sources = useMemo(() => Object.fromEntries(SESSION_ARTS.map((k) => [k, artworkSources(k)])), []);
  const plan = useMemo(
    () => buildPlan({ factor, group: form.group - 1, arts: SESSION_ARTS }),
    [factor, form.group],
  );
  const trial = plan[trialIndex];

  // 画像の縦横比は、読み込んでから分かる。表示サイズを決めるので、先に全部読んでおく。
  useEffect(() => {
    for (const key of SESSION_ARTS) {
      const img = new Image();
      img.onload = () => setAspects((a) => ({ ...a, [key]: img.naturalWidth / img.naturalHeight }));
      img.src = sources[key].colorSrc;
      new Image().src = sources[key].simpleSrc;
    }
  }, [sources]);

  useEffect(() => {
    const tracker = trackerRef.current;
    return () => tracker.stop();
  }, []);

  useEffect(() => {
    const watching = phase === "validating" || phase === "fixation" || phase === "viewing";
    trackerRef.current.setGazeDotVisible(!watching);
    trackerRef.current.setVideoVisible(!watching);
  }, [phase]);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  // 見る距離と画面の横幅は聞かない(参加者の入力が不正確で、視角への換算に使えないため)。
  // 視角(度)の値はnullになり、指標はpxで記録する。保存データの形は、以前のファイルとそろえて残す。
  const viewing = useMemo(() => ({ distanceCm: null, screenWidthCm: null, screenWidthPx: window.screen.width }), []);

  const cameraHeight = useMemo(() => readCameraHeight(window.location.search), []);
  const handleStart = useCallback(async () => {
    setPhase("starting");
    const mode = await trackerRef.current.start({ cameraHeight });
    setPhase(mode === "webgazer" ? "calibrating" : "unavailable");
  }, [cameraHeight]);
  const handleCalibrate = useCallback((x, y) => trackerRef.current.calibrate(x, y), []);
  // 【一時的】&guide=1 のとき、鑑賞中に見る場所の印を順に出す(精度の確認用)。
  const guide = useMemo(() => readGuide(window.location.search), []);
  const [guideStep, setGuideStep] = useState(0);
  useEffect(() => {
    if (!guide || phase !== "viewing") return;
    setGuideStep(0);
    const id = setInterval(() => setGuideStep((n) => n + 1), GUIDE_STEP_MS);
    return () => clearInterval(id);
  }, [guide, phase]);
  const fixationElRef = useRef(null); // 中央の「＋」の要素
  const fixationRef = useRef(null); // 直前の「＋」の間の視線 { center, samples }
  const calibrationCountRef = useRef(0); // 較正を終えた回数(やり直しを含む)
  const handleCalibrationComplete = useCallback(() => {
    calibrationCountRef.current += 1;
    setPhase("validating");
  }, []);
  // 較正の直後の「確認の点」の記録。較正をやり直すと、その較正の分が増える(calibrationNoで作品と対応づける)。
  const validationsRef = useRef([]);
  const handleValidationComplete = useCallback(({ points }) => {
    validationsRef.current.push({
      calibrationNo: calibrationCountRef.current,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      points: points.map((p) => ({
        x: Math.round(p.x),
        y: Math.round(p.y),
        samples: p.samples.map((q) => ({ t: Math.round(q.t), x: Math.round(q.x), y: Math.round(q.y) })),
      })),
    });
    setPhase("ready");
  }, []);

  // 表示サイズ: 画面に収まる最大サイズを「大」とし、その割合で縮小する。
  const aspect = trial ? aspects[trial.art] ?? 1 : 1;
  const fitWidth = Math.min(window.innerWidth * 0.96, window.innerHeight * 0.92 * aspect);
  const displayWidth = trial ? Math.round(fitWidth * SIZE_SCALE[trial.condition.size]) : 0;
  const displayHeight = Math.round(displayWidth / aspect);

  // 中央の十字を見せてから、作品を出す。
  // 「＋」を見ている間の視線も記録する(データとして残すだけ。これを使ったずれの補正は、試して精度が下がったため外した)。
  useEffect(() => {
    if (phase !== "fixation") return;
    const tracker = trackerRef.current;
    const el = fixationElRef.current?.getBoundingClientRect();
    const center = el ? { x: el.left + el.width / 2, y: el.top + el.height / 2 } : null;
    const t0 = performance.now();
    const samples = [];
    const onGaze = (event) => {
      const { x, y, t } = event.detail;
      samples.push({ t: t - t0, x, y });
    };
    tracker.addEventListener("gaze", onGaze);
    fixationRef.current = { center, samples };
    const timer = setTimeout(() => setPhase("viewing"), FIXATION_MS);
    return () => {
      clearTimeout(timer);
      tracker.removeEventListener("gaze", onGaze);
    };
  }, [phase]);

  useEffect(() => {
    if (phase !== "viewing") return;
    const tracker = trackerRef.current;
    const aois = AOIS_BY_ART[trial.art];
    const rect = paintingRef.current.getBoundingClientRect();
    const t0 = performance.now();
    const samples = [];

    const onGaze = (event) => {
      const { x, y, t } = event.detail;
      samples.push({ t: t - t0, x, y, u: (x - rect.left) / rect.width, v: (y - rect.top) / rect.height });
    };
    tracker.addEventListener("gaze", onGaze);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      tracker.removeEventListener("gaze", onGaze);
      const inside = samples.filter((s) => s.u >= 0 && s.u <= 1 && s.v >= 0 && s.v <= 1);
      const dwell = computeDwell(samples, aois);
      const attendedAt = computeAttentionTimes(samples, aois, THRESHOLD_MS);
      const summary = summarizeAttention(dwell, aois, THRESHOLD_MS, attendedAt);
      const visits = computeVisits(samples, aois, { minVisitMs: MIN_VISIT_MS });
      const dispersionPx = dispersion(inside);
      const pathPx = pathLength(inside);
      setResults((rs) => [
        ...rs,
        {
          trial,
          rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          elapsedMs: performance.now() - t0,
          calibrationNo: calibrationCountRef.current,
          fixation: fixationRef.current,
          guide: guide ? { stepMs: GUIDE_STEP_MS, targets: GUIDE_TARGETS[trial.art] } : null,
          samples,
          summary,
          visits,
          outsideMs: dwell.outsideMs,
          metrics: {
            dispersionPx,
            dispersionDeg: pxToDegrees(dispersionPx, viewing),
            pathLengthPx: pathPx,
            pathLengthDeg: pxToDegrees(pathPx, viewing),
            meanCenterDistance: meanCenterDistance(samples, rect.width / rect.height),
          },
        },
      ]);
      const last = trialIndex + 1 >= plan.length;
      setTrialIndex(trialIndex + 1);
      setPhase(last ? "done" : "ready");
    };
    const timer = setTimeout(finish, DURATION_SEC * 1000);
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !isOnline) {
        clearTimeout(timer);
        finish();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      clearTimeout(timer);
      tracker.removeEventListener("gaze", onGaze);
      window.removeEventListener("keydown", onKeyDown);
    };
    // 鑑賞中に別の値が変わっても、記録を取り直さない(開始時の値で動かす)。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const labelOf = (art, id) => (id === null ? "作品の外" : AOIS_BY_ART[art].find((a) => a.id === id).label);

  const buildPayload = () => ({
      meta: {
        date: new Date().toISOString(),
        participantId: form.participantId,
        group: form.group,
        factor,
        durationSec: DURATION_SEC,
        viewing,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio,
        thresholdMs: THRESHOLD_MS,
        minVisitMs: MIN_VISIT_MS,
        fixationMs: FIXATION_MS,
        camera: { requestedHeight: cameraHeight, video: trackerRef.current?.getVideoSize() ?? null },
        guide,
        validation: { stepMs: VALIDATION_STEP_MS, skipMs: VALIDATION_SKIP_MS, records: validationsRef.current },
        calibration: { points: CALIBRATION_POINTS.length, clicksPerPoint: CLICKS_PER_POINT, count: calibrationCountRef.current },
        plan: plan.map((t) => ({ position: t.position, art: t.art, level: t.level })),
        submissionId: submissionIdRef.current,
        online: isOnline,
        consent: isOnline ? { agreedAt: consentAtRef.current, version: CONSENT_VERSION } : null,
        device: deviceInfo(),
      },
      trials: results.map((r) => ({
        position: r.trial.position,
        art: r.trial.art,
        genre: sources[r.trial.art].genre,
        condition: r.trial.condition,
        display: {
          leftPx: Math.round(r.rect.left),
          topPx: Math.round(r.rect.top),
          widthPx: Math.round(r.rect.width),
          heightPx: Math.round(r.rect.height),
        },
        elapsedMs: Math.round(r.elapsedMs),
        calibrationNo: r.calibrationNo,
        // 直前の「＋」の間の視線。centerは「＋」の中心(画面上のpx)、tは「＋」を出してからのms。
        fixation: r.fixation
          ? {
              centerX: r.fixation.center ? Math.round(r.fixation.center.x) : null,
              centerY: r.fixation.center ? Math.round(r.fixation.center.y) : null,
              samples: r.fixation.samples.map((p) => ({ t: Math.round(p.t), x: Math.round(p.x), y: Math.round(p.y) })),
            }
          : null,
        guide: r.guide,
        sampleCount: r.samples.length,
        metrics: r.metrics,
        aois: r.summary.rows,
        visits: r.visits.map((v) => ({
          id: v.id,
          startMs: Math.round(v.startMs),
          endMs: Math.round(v.endMs),
          durationMs: Math.round(v.durationMs),
        })),
        outsideMs: r.outsideMs,
        samples: r.samples.map((s) => ({
          t: Math.round(s.t),
          x: Math.round(s.x),
          y: Math.round(s.y),
          u: Number(s.u.toFixed(4)),
          v: Number(s.v.toFixed(4)),
        })),
      })),
  });

  const download = () => {
    const payload = buildPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `experiment-${form.participantId || "anon"}-${factor}-g${form.group}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const submit = useCallback(async () => {
    setSendStatus("sending");
    const body = buildSubmission(buildPayload(), { submissionId: submissionIdRef.current, token: online.token });
    const res = await sendSubmission(online.endpoint, body);
    setSendStatus(res.ok ? "ok" : "failed");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results]);

  // 3作品が終わったら、オンラインのときは自動で送る。
  const autoSent = useRef(false);
  useEffect(() => {
    if (phase !== "done" || !isOnline || autoSent.current) return;
    autoSent.current = true;
    submit();
  }, [phase, isOnline, submit]);

  const restart = () => {
    setResults([]);
    setTrialIndex(0);
    setPhase("setup");
  };

  if (online.invalid) {
    return (
      <div className="observe">
        <div className="observe__panel">
          <h1>このリンクは使えません</h1>
          <p>データの送信先が正しくありません。リンクを案内した人に連絡してください。</p>
        </div>
      </div>
    );
  }

  if (phase === "calibrating") {
    return <CalibrationScreen onCalibrate={handleCalibrate} onComplete={handleCalibrationComplete} />;
  }

  if (phase === "validating") {
    return <ValidationScreen tracker={trackerRef.current} onComplete={handleValidationComplete} />;
  }

  if (phase === "fixation") {
    return (
      <div className="observe">
        <div className="experiment__fixation" ref={fixationElRef}>+</div>
      </div>
    );
  }

  if (phase === "viewing") {
    const { useFlat, filter } = displayFor(trial.condition);
    return (
      <div className="observe">
        <div className="observe__stage">
          <div className="experiment__paintingBox" style={{ width: displayWidth, height: displayHeight }}>
            <img
              ref={paintingRef}
              className="observe__painting"
              src={useFlat ? sources[trial.art].simpleSrc : sources[trial.art].colorSrc}
              alt="鑑賞する作品"
              style={{ width: displayWidth, height: displayHeight, filter }}
            />
            {guide && GUIDE_TARGETS[trial.art]?.[guideStep] && (
              <div
                className="experiment__guideMark"
                style={{ left: `${GUIDE_TARGETS[trial.art][guideStep].u * 100}%`, top: `${GUIDE_TARGETS[trial.art][guideStep].v * 100}%` }}
              />
            )}
          </div>
        </div>
        <div className="observe__progress" style={{ animationDuration: `${DURATION_SEC}s` }} />
      </div>
    );
  }

  return (
    <div className="observe">
      <div className="observe__panel">
        {phase === "consent" && (
          <>
            <h1>実験へのご協力のお願い</h1>
            <p>
              絵を見ているときの視線を調べる実験です。パソコンのWebカメラで目の動きを読み取り、画面のどこを見ているかを推定します。
              所要時間は、約5分です。
            </p>
            <ul className="experiment__list">
              <li>
                <strong>記録するもの:</strong> 視線の位置と時刻、画面の大きさ、ブラウザの種類。
              </li>
              <li>
                <strong>記録しないもの:</strong> カメラの映像と写真。映像は、お使いのパソコンの中だけで処理し、外には送りません。
              </li>
              <li>
                <strong>送り先:</strong> 最後に、記録した数字を、インターネットを通じて、研究者のGoogleアカウントのドライブに送ります。
              </li>
              <li>
                <strong>使い道:</strong> この研究（卒業論文）の分析にだけ使い、個人が特定される形では公表しません。
              </li>
              <li>
                <strong>やめたいとき:</strong> 画面を閉じれば、いつでもやめられます。最後の送信の前にやめた場合、データは送られません。
              </li>
              <li>ご質問は、このリンクを案内した人にお尋ねください。</li>
            </ul>
            <label className="observe__check">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> 上の内容を読み、同意します
            </label>
            <button
              disabled={!agreed}
              onClick={() => {
                consentAtRef.current = new Date().toISOString();
                setPhase("setup");
              }}
            >
              同意して進む
            </button>
          </>
        )}

        {phase === "setup" && (
          <>
            <h1>実験: {factorInfo.label}</h1>
            <p>{factorInfo.intro}</p>
            {guide && <p className="observe__note">【精度の確認用】鑑賞中に、見る場所の印が{GUIDE_STEP_MS / 1000}秒ごとに移ります。印の中心を見てください。</p>}
            <p>
              3つの作品（室内画・風景画・人物画）を、1作品{DURATION_SEC}秒ずつ順に鑑賞します。1人が同じ作品を見るのは1回です。
              作品と条件の組み合わせは、グループ番号で決まります。
              <br />
              {isOnline ? "" : "鑑賞中はEscキーで途中終了できます。"}映像は外部に送信されません。
            </p>
            {isOnline && (
              <>
                <ul className="experiment__list">
                  <li>明るい場所で、顔全体がカメラに映るようにしてください。</li>
                  <li>画面から腕の長さくらい離れて座り、最後まで、頭の位置をできるだけ動かさないでください。</li>
                  <li>ほかのアプリや通知は、閉じてください。</li>
                  <li>下のボタンで全画面にしてから、開始してください。</li>
                </ul>
                <button type="button" onClick={() => document.documentElement.requestFullscreen?.()}>
                  全画面にする
                </button>
              </>
            )}
            <div className="observe__options">
              <fieldset>
                <legend>参加者</legend>
                {isOnline ? (
                  <p className="observe__check">参加者番号: {form.participantId}（自動で付けました）</p>
                ) : (
                  <label className="observe__check">
                    ID:{" "}
                    <input
                      type="text"
                      placeholder="例: P01"
                      value={form.participantId}
                      onChange={(e) => set("participantId")(e.target.value)}
                    />
                  </label>
                )}
                {online.group ? (
                  <p className="observe__check">グループ: {GROUP_LETTER[form.group]}</p>
                ) : (
                  <label className="observe__check">
                    グループ:{" "}
                    <select value={form.group} onChange={(e) => set("group")(Number(e.target.value))}>
                      {[1, 2, 3].map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </fieldset>
            </div>
            <p className="observe__note">
              このグループの順番と条件:{" "}
              {plan
                .map((t) => `${t.position + 1}. ${sources[t.art].genre}（${levelLabel(factor, t.level)}）`)
                .join(" → ")}
            </p>
            <button onClick={handleStart}>
              Webカメラを起動して開始
            </button>
          </>
        )}

        {phase === "starting" && <p>Webカメラを起動しています…</p>}

        {phase === "unavailable" && (
          <>
            <p>Webカメラを利用できませんでした。カメラの接続と権限設定を確認してください。</p>
            <button onClick={handleStart}>もう一度試す</button>
          </>
        )}

        {phase === "ready" && trial && (
          <>
            <h1>
              作品 {trialIndex + 1} / {plan.length}
            </h1>
            <p>
              準備ができたらボタンを押してください。中央の＋を見たあと、作品が表示されます。自由に鑑賞してください（{DURATION_SEC}秒）。
            </p>
            <div className="observe__actions">
              <button onClick={() => setPhase("fixation")}>表示する</button>
              <button onClick={() => setPhase("calibrating")}>較正をやり直す</button>
            </div>
          </>
        )}

        {phase === "done" && isOnline && (
          <>
            <h1>終了しました</h1>
            {sendStatus === "sending" && <p>記録を送信しています。このまま、しばらくお待ちください…</p>}
            {sendStatus === "ok" && <p>記録を送信しました。ご協力ありがとうございました。このページは、閉じていただいて構いません。</p>}
            {sendStatus === "failed" && (
              <>
                <p>
                  送信できたか確認できませんでした。インターネットの接続を確認して、「もう一度送る」を押してください。
                  何度か試してもうまくいかない場合は、「結果をファイルに保存」して、このリンクを案内した人に送ってください。
                </p>
                <div className="observe__actions">
                  <button onClick={submit}>もう一度送る</button>
                  <button onClick={download}>結果をファイルに保存</button>
                </div>
              </>
            )}
          </>
        )}

        {phase === "done" && !isOnline && (
          <>
            <h1>終了</h1>
            <p>
              {results.length}作品の記録が取れました。JSONで保存してください。
            </p>
            <table className="observe__table">
              <thead>
                <tr>
                  <th>順</th>
                  <th>作品</th>
                  <th>条件</th>
                  <th>最も長く見た領域</th>
                  <th>注目した領域</th>
                  <th>散らばり</th>
                  <th>移動距離</th>
                  <th>サンプル</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => {
                  const top = [...r.summary.rows].sort((a, b) => b.dwellMs - a.dwellMs)[0];
                  const deg = (px, d) => (d === null ? `${Math.round(px)}px` : `${d.toFixed(1)}°`);
                  return (
                    <tr key={r.trial.position}>
                      <td>{r.trial.position + 1}</td>
                      <td>
                        {sources[r.trial.art].title}（{sources[r.trial.art].genre}）
                      </td>
                      <td>{levelLabel(r.trial.factor, r.trial.level)}</td>
                      <td>{top.dwellMs > 0 ? `${top.label} ${pct(top.share)}` : "—"}</td>
                      <td>
                        {r.summary.attendedCount} / {r.summary.totalCount}
                      </td>
                      <td>
                        {r.metrics.dispersionPx === null ? "—" : deg(r.metrics.dispersionPx, r.metrics.dispersionDeg)}
                      </td>
                      <td>
                        {r.metrics.pathLengthPx === null ? "—" : deg(r.metrics.pathLengthPx, r.metrics.pathLengthDeg)}
                      </td>
                      <td>
                        {r.samples.length}（{(r.samples.length / (r.elapsedMs / 1000)).toFixed(1)}Hz）
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <h2 className="observe__subheading">領域で分けた図</h2>
            <p className="observe__note">
              緑＝注目した領域（累積の滞在が{sec(THRESHOLD_MS)}秒以上）、赤＝注目していない領域。番号は注目した順。
            </p>
            <label className="observe__check">
              <input type="checkbox" checked={showPoints} onChange={(e) => setShowPoints(e.target.checked)} />
              視線の点を表示
            </label>
            <div className="experiment__figures">
              {results.map((r) => {
                const { useFlat, filter } = displayFor(r.trial.condition);
                return (
                  <div key={r.trial.position}>
                    <AoiFigure
                      src={useFlat ? sources[r.trial.art].simpleSrc : sources[r.trial.art].colorSrc}
                      filter={filter}
                      aois={AOIS_BY_ART[r.trial.art]}
                      rows={r.summary.rows}
                      samples={r.samples}
                      aspect={aspects[r.trial.art] ?? 1}
                      width={FIGURE_WIDTH}
                      showPoints={showPoints}
                    />
                    <p className="observe__note">
                      {r.trial.position + 1}. {sources[r.trial.art].title}（{levelLabel(r.trial.factor, r.trial.level)}）
                    </p>
                  </div>
                );
              })}
            </div>
            {results.map((r) => (
              <details key={r.trial.position}>
                <summary>
                  {sources[r.trial.art].title}の見た順番（領域の遷移）
                </summary>
                <p className="observe__note">
                  {r.visits.map((v) => `${labelOf(r.trial.art, v.id)}（${sec(v.startMs)}〜${sec(v.endMs)}秒）`).join(" → ") ||
                    "記録なし"}
                </p>
              </details>
            ))}
            <p className="observe__note">
              散らばり＝視線の重心からの距離。移動距離＝視線の動いた長さの合計。
              単位はpx（画面の画素）です。
            </p>
            <div className="observe__actions">
              <button onClick={download}>結果をJSONで保存</button>
              <button onClick={restart}>最初から</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
