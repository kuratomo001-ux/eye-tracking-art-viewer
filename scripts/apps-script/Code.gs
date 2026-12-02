// 実験のデータを受け取って、Googleドライブに保存する Google Apps Script。
// 設定の手順は docs/online-collection.md を参照。
//
// 設定する値:
//   FOLDER_ID : データを保存するGoogleドライブのフォルダのID(フォルダを開いたときのURLの末尾の文字列)
//   SHEET_ID  : (任意) 受信の一覧を書くスプレッドシートのID。使わなければ空のままにする
//   TOKEN     : (任意) 「プロジェクトの設定」の「スクリプト プロパティ」に、名前 TOKEN で合言葉を入れる。
//               入れた場合、実験のリンクの &k= と同じ合言葉を付けたデータだけを受け付ける
const FOLDER_ID = "ここにフォルダのIDを入れる";
const SHEET_ID = "";

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const body = JSON.parse(e.postData.contents);
    const token = PropertiesService.getScriptProperties().getProperty("TOKEN");
    if (token && body.token !== token) return reply({ ok: false, error: "token" });

    const data = body.data;
    if (!data || !data.meta || !Array.isArray(data.trials)) return reply({ ok: false, error: "format" });
    const id = String(body.submissionId || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 64);
    if (!id) return reply({ ok: false, error: "id" });

    const safe = (v) => String(v == null ? "" : v).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
    const name = "experiment-" + safe(data.meta.participantId) + "-" + safe(data.meta.factor) + "-g" + Number(data.meta.group) + "-" + id + ".json";
    const folder = DriveApp.getFolderById(FOLDER_ID);

    // 同じ送信を、やり直しで二重に保存しない(返事が届かず、参加者がもう一度送ったとき)
    if (folder.getFilesByName(name).hasNext()) return reply({ ok: true, duplicate: true });

    folder.createFile(name, JSON.stringify(data), "application/json");

    if (SHEET_ID) {
      const sheet = SpreadsheetApp.openById(SHEET_ID).getSheets()[0];
      sheet.appendRow([
        new Date(), data.meta.participantId, data.meta.group, data.meta.factor,
        data.trials.length, data.trials.map((t) => t.sampleCount).join("/"), name,
      ]);
    }
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// ブラウザでURLを開いたとき、受付が動いているか確かめるための返事
function doGet() {
  return reply({ ok: true, message: "実験データの受付は動いています" });
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
