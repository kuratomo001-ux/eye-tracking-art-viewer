// オンラインでデータを集めるときの部品(リンクの読み取り、送信用のデータ作り、送信)。
// 実験のリンクに ?send=<送信先> を付けたときだけ、オンラインの流れ(同意・自動送信)になる。
//   例: ?mode=experiment&factor=info&group=1&send=<Apps ScriptのURL>&k=<合言葉>
// group を付けると、その参加者のグループが決まる(グループごとに別のリンクを配る)。

// 送信先として認めるURL。リンクを書き換えられて、データが別の場所へ送られるのを防ぐ。
// Googleの Apps Script と、開発用の自分のパソコン(localhost)だけ。
const ALLOWED_ENDPOINTS = [
  /^https:\/\/script\.google\.com\//,
  /^https:\/\/script\.googleusercontent\.com\//,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//,
];

// 戻り値: { endpoint(使える送信先。無ければnull), invalid(sendが付いているのに使えない), token, group(1〜3。無ければnull) }
export function readOnlineParams(search) {
  const q = new URLSearchParams(search);
  const raw = q.get("send");
  const endpoint = raw && ALLOWED_ENDPOINTS.some((re) => re.test(raw)) ? raw : null;
  const group = Number(q.get("group"));
  return { endpoint, invalid: Boolean(raw) && !endpoint, token: q.get("k") || null, group: [1, 2, 3].includes(group) ? group : null };
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
// 同じ送信を、やり直しても二重に保存しないための番号。
export const newSubmissionId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : hex(crypto.getRandomValues(new Uint8Array(16))));
// 氏名の代わりの、自動の参加者番号(例: O3F9A1)。
export const newParticipantId = () => `O${hex(crypto.getRandomValues(new Uint8Array(3))).toUpperCase()}`;

// 環境による視線の精度の違いを、あとで確認するための記録。映像や個人を特定する情報は含めない。
export function deviceInfo(win = window, nav = navigator) {
  return {
    userAgent: nav.userAgent,
    platform: nav.platform,
    language: nav.language,
    screenWidth: win.screen.width,
    screenHeight: win.screen.height,
    hardwareConcurrency: nav.hardwareConcurrency ?? null,
  };
}

export const buildSubmission = (data, { submissionId, token }) => JSON.stringify({ submissionId, token, data });

// 送信する。戻り値: { ok, reason }。
// 送信先の返事(JSON)が読めて ok:true のときだけ成功とする。返事が読めないときは、届いたかどうか分からないので
// 失敗として扱い、参加者にもう一度押してもらう(同じ submissionId なので、二重には保存されない)。
export async function sendSubmission(endpoint, body, { timeoutMs = 60000, fetchFn = (...a) => fetch(...a) } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // text/plain にすると、ブラウザの事前確認(プリフライト)が要らず、Apps Scriptで受け取れる。
    const res = await fetchFn(endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body, signal: ctrl.signal, redirect: "follow" });
    const json = await res.json();
    return json?.ok === true ? { ok: true } : { ok: false, reason: json?.error ?? `status ${res.status}` };
  } catch (e) {
    return { ok: false, reason: String(e) };
  } finally {
    clearTimeout(timer);
  }
}
