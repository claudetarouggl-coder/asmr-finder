"use strict";
// data/cache/videos.json にタグを付けて docs/ に出力する
const fs = require("fs");
const path = require("path");
const { ROOT, readJson, writeAtomic, readChannels } = require("./lib/data");
const { tagVideo } = require("./lib/tagger");

// 30日を超えた取得データでは出力しない（YouTube の API データは30日以内に取り直す決まり）
const MAX_AGE_DAYS = 30;
const fetchedAt = fs.statSync(path.join(ROOT, "data/cache/videos.json")).mtimeMs;
const ageDays = (Date.now() - fetchedAt) / 86400000;
if (ageDays > MAX_AGE_DAYS) throw new Error(`取得データが ${Math.floor(ageDays)} 日前のもの。先に node fetch.js`);

const manual = readJson("data/manual-tags.json", {});
const videos = readJson("data/cache/videos.json")
  .filter(v => !(manual[v.id] && manual[v.id].hide))
  .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
const tagDefs = readJson("data/tags.json");
const defaults = new Map(readChannels().map(c => [c.channel_url, c.default_voice]));

const tagIndex = new Map(tagDefs.map((t, i) => [t.id, i]));
const VOICE = [null, "none", "whisper", "talking"];
const BASIS = [null, "title", "description", "channel", "manual"];
const LEN = ["len-10", "len-30", "len-60", "len-long"];
const channels = [];
const channelIndex = new Map();

// 画面用の形。c=チャンネル番号 p=投稿日時(秒) s=長さ(秒) l=長さの区分 g=タグ番号 k=声の区分 b=声の根拠
const rows = videos.map(v => {
  if (!channelIndex.has(v.channelKey)) {
    const handle = /\/(@[^/?]+|UC[\w-]{22})/.exec(v.channelKey);
    channelIndex.set(v.channelKey, channels.push({ k: handle ? handle[1] : v.channelKey, n: v.channelName }) - 1);
  }
  const r = tagVideo(v, tagDefs, defaults.get(v.channelKey), manual[v.id]);
  return {
    i: v.id, t: v.title, c: channelIndex.get(v.channelKey), p: Date.parse(v.publishedAt) / 1000, s: v.seconds,
    l: LEN.indexOf(r.len), g: r.tags.map(id => tagIndex.get(id)).filter(n => n !== undefined),
    k: VOICE.indexOf(r.voice), b: BASIS.indexOf(r.voiceBasis),
  };
});

// 動画は新しい順に CHUNK 本ずつのファイルに分ける。画面は最初の1つで表示を始め、残りを後から読む。
// ファイル名に取得日時を入れる（古い data.json と新しい動画ファイルが混ざると、チャンネル番号がずれる）
const CHUNK = 5000;
const stamp = Math.floor(fetchedAt / 1000);
const docs = path.join(ROOT, "docs");
fs.mkdirSync(docs, { recursive: true });
for (const f of fs.readdirSync(docs)) if (/^v-\d+-\d+\.json$/.test(f)) fs.rmSync(path.join(docs, f));
const files = [];
for (let i = 0; i < rows.length; i += CHUNK) {
  files.push(`v-${stamp}-${i / CHUNK}.json`);
  writeAtomic(`docs/${files.at(-1)}`, JSON.stringify(rows.slice(i, i + CHUNK)));
}

const data = {
  d: stamp, // 取得日時。画面はこれが30日を超えたら動画を出さない
  c: channels,
  t: tagDefs.map(t => ({ id: t.id, c: t.category, ja: t.names.ja, en: t.names.en })),
  f: files,
};
writeAtomic("docs/data.json", JSON.stringify(data));
for (const f of ["index.html", "app.js", "style.css"]) {
  fs.copyFileSync(path.join(ROOT, "web", f), path.join(ROOT, "docs", f));
}
fs.writeFileSync(path.join(ROOT, "docs", ".nojekyll"), "");

const bytes = ["data.json", ...files].reduce((n, f) => n + fs.statSync(path.join(docs, f)).size, 0);
const counts = tagDefs.map((t, i) => [t.id, rows.filter(r => r.g.includes(i)).length]).sort((a, b) => b[1] - a[1]);
const untagged = rows.filter(r => !r.g.length).length;
console.log(`動画 ${rows.length}本・チャンネル ${channels.length}・データ ${(bytes / 1024).toFixed(0)}KB（${files.length}ファイルに分割）`);
console.log("タグ上位: " + counts.slice(0, 12).map(c => c.join(" ")).join(", "));
console.log(`タグなし ${untagged}本 (${(untagged / rows.length * 100 || 0).toFixed(1)}%)`);
console.log("声の根拠: " + BASIS.map((b, i) => `${b || "未確認"} ${rows.filter(r => r.b === i).length}`).join(", "));
