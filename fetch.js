"use strict";
// 検索ワードの新着と、対象チャンネルの動画を YouTube Data API v3 で集めて data/cache/videos.json に書く。
//   node fetch.js [--search[=ワード数の上限]]
// 状態（data/state/*.tsv）の source: s=検索で拾った c=自動で対象にしたチャンネル h=channels.tsv のチャンネル
// x=載せない（取り直さない。ID を覚えて毎回取り直すのを防ぐ）
const fs = require("fs");
const os = require("os");
const path = require("path");
const { readTsv, writeTsv, writeAtomic, readChannels } = require("./lib/data");
const collect = require("./lib/collect");

const DEFAULT_WORDS = 30;
// ponytail: 過去分は新しい順に300本（6ページ）まで。全部取るならこの値を Infinity にする（BUDGET の見積もりも直す）
const BACKFILL_PAGES = 6;
const MAX_BACKFILL_PER_RUN = 100;
const BUDGET = 9000; // 1回の実行で使う API の単位の上限
const MARGIN = 200; // 取り直しの確保分に足す余裕
const VIDEOS = "data/state/videos.tsv";
const CHANNELS = "data/state/channels.tsv";

const option = /^--search(?:=([1-9]\d*))?$/.exec(process.argv[2] || "");
if (process.argv.length > 3 || (process.argv[2] !== undefined && !option)) {
  throw new Error("使い方: node fetch.js [--search[=正の整数]]");
}
const wordLimit = option ? Number(option[1] || DEFAULT_WORDS) : 0;

// キーは環境変数（GitHub Actions の秘密情報）か、手元のリポジトリの外のファイルから読む
const KEY = (process.env.GITHUB_ACTIONS ? process.env.YT_API_KEY || "" :
  fs.readFileSync(path.join(os.homedir(), ".claude/keys/youtube-asmr-index.txt"), "utf8")).trim();
if (!KEY) throw new Error("YouTube の API キーが無い（Actions では秘密情報 YT_API_KEY）");

let units = 0; // search は1回100単位、ほかの list 系は1単位

// URL にはキーが入るので、URL を含む値は出力しない。再試行は通信の失敗と 5xx だけ1回
async function api(resource, params) {
  const url = `https://www.googleapis.com/youtube/v3/${resource}?${new URLSearchParams({ ...params, key: KEY })}`;
  for (let attempt = 1; ; attempt++) {
    units += resource === "search" ? 100 : 1;
    let res, body;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      body = await res.json();
    } catch (e) {
      if (attempt < 2 && (!res || res.ok || res.status >= 500)) continue;
      const cause = (e.cause && e.cause.code) || e.name;
      throw new Error(`${resource} ${res ? res.status : "通信の失敗"} (${cause})`);
    }
    if (res.ok) return body;
    if (res.status >= 500 && attempt < 2) continue;
    const err = body.error || {};
    const reason = (err.errors || []).map(e => e.reason).join(",");
    throw new Error(`${resource} ${res.status} ${reason}: ${err.message}`.replaceAll(KEY, "***"));
  }
}

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  let videos = new Map(readTsv(VIDEOS, []).map(v => [v.id, v]));
  const channels = new Map(readTsv(CHANNELS, []).map(c => [c.id, c]));
  const before = videos; // addFound は元の Map を書き換えない
  let searches = 0, searchFailed = 0, channelFailed = 0, added = 0, backfilled = 0;

  const activeIds = () => [...videos.values()].filter(v => v.source !== "x").map(v => v.id);
  // 取り直しの分を確保したうえで、あと cost 単位使えるか
  const fits = cost => units + Math.ceil(activeIds().length / 50) + MARGIN + cost <= BUDGET;
  const failure = (label, e) => console.error(`失敗 ${label}: ${e.message.replaceAll(KEY, "***")}`);

  // 1. 検索
  if (wordLimit) {
    const { run, skipped } = collect.pickWords(readTsv("data/queries.tsv"), collect.dayNumber(Date.now()), wordLimit);
    if (skipped.length) console.log(`上限を超えたので回さない: ${skipped.join(", ")}`);
    const hadSearch = [...before.values()].some(v => v.source === "s");
    search: for (const [n, word] of run.entries()) {
      for (const videoDuration of ["medium", "long"]) {
        if (!fits(100)) {
          console.log(`API の枠が足りないので検索を打ち切る: ${run.slice(n).join(", ")}`);
          break search;
        }
        let items;
        try {
          searches++;
          ({ items } = await api("search", {
            part: "snippet", type: "video", order: "date", maxResults: "50", q: word, videoDuration,
          }));
        } catch (e) {
          searchFailed++;
          failure(`検索 ${word}`, e);
          break;
        }
        if (hadSearch && items.length === 50 && items.every(i => !before.has(i.id.videoId))) {
          console.log(`取りこぼしの疑い: ${word}`);
        }
        const found = items.filter(i => i.snippet.liveBroadcastContent === "none")
          .map(i => ({ id: i.id.videoId, channel: i.snippet.channelId }));
        const size = videos.size;
        videos = collect.addFound(videos, found, "s", today);
        added += videos.size - size;
      }
    }
  }

  // 2〜3 は検索つきの実行のときだけ（push のたびに全チャンネルを見ると枠を使う）。状態が空の初回は行う
  const checkChannels = wordLimit > 0 || !channels.size;

  // 2. チャンネルの対象化。channels.tsv の行を先に足す（同じチャンネルを c で足さないように）
  const channelCount = channels.size;
  const keys = new Set([...channels.values()].filter(c => c.source === "h").map(c => c.key));
  for (const ch of checkChannels ? readChannels() : []) {
    if (keys.has(ch.channel_url)) continue;
    try {
      const byId = /\/channel\/(UC[\w-]{22})/.exec(ch.channel_url);
      const found = await api("channels", { part: "id", ...(byId ? { id: byId[1] } : { forHandle: ch.handle }) });
      const item = found.items && found.items[0];
      if (!item) throw new Error("チャンネルが見つからない");
      // 自動で足した後に channels.tsv に書いた場合は、過去分から取り直す
      if (channels.has(item.id)) videos = collect.toHand(videos, item.id);
      channels.set(item.id, { id: item.id, source: "h", key: ch.channel_url, backfilled: "" });
    } catch (e) {
      channelFailed++;
      failure(ch.name || ch.handle, e);
    }
  }
  for (const id of checkChannels ? collect.channelsToAdd(videos, channels) : []) {
    channels.set(id, { id, source: "c", key: collect.channelUrl(id), backfilled: "" });
  }
  const newChannels = channels.size - channelCount;

  // 3. チャンネルの確認。過去分を取っていないチャンネルは300本まで、取ったチャンネルは最初の50本
  let backfillTries = 0, outOfBudget = 0, overLimit = 0;
  for (const ch of checkChannels ? collect.rotate([...channels.values()], collect.dayNumber(Date.now())) : []) {
    const full = !ch.backfilled;
    if (full && backfillTries >= MAX_BACKFILL_PER_RUN) {
      overLimit++;
      continue;
    }
    const pages = full ? BACKFILL_PAGES : 1;
    if (!fits(pages)) {
      outOfBudget++;
      continue;
    }
    if (full) backfillTries++;
    try {
      const found = [];
      let pageToken = "";
      for (let page = 0; page < pages; page++) {
        const res = await api("playlistItems", {
          part: "contentDetails", maxResults: "50",
          playlistId: ch.id.replace(/^UC/, "UU"), // アップロード一覧
          ...(pageToken && { pageToken }),
        });
        found.push(...res.items.map(i => ({ id: i.contentDetails.videoId, channel: ch.id })));
        pageToken = res.nextPageToken;
        if (!pageToken || !res.items.length) break;
      }
      const size = videos.size;
      videos = collect.addFound(videos, found, ch.source, today);
      added += videos.size - size;
      if (full) {
        channels.set(ch.id, { ...ch, backfilled: today });
        backfilled++;
      }
    } catch (e) {
      channelFailed++;
      failure(ch.key, e);
    }
  }
  if (overLimit) console.log(`過去分は1回${MAX_BACKFILL_PER_RUN}チャンネルまで。残り ${overLimit} は次の回`);
  if (outOfBudget) console.log(`API の枠が足りないのでチャンネル ${outOfBudget} を飛ばした`);

  // 4. 取り直し。打ち切らない。1回でも失敗したら何も書かない
  const ids = activeIds();
  const items = [];
  for (let i = 0; i < ids.length; i += 50) {
    const page = await api("videos", {
      part: "snippet,contentDetails,liveStreamingDetails", id: ids.slice(i, i + 50).join(","),
    });
    items.push(...page.items);
  }
  const result = collect.applyFetched(videos, items, channels);
  // 空で上書きすると公開サイトが空になる
  if (!result.output.length) throw new Error("収録する動画が無い");

  // 5. 書き出し
  writeAtomic("data/cache/videos.json", JSON.stringify(result.output));
  writeTsv(VIDEOS, ["id", "channel", "source", "first"], [...result.videos.values()]);
  writeTsv(CHANNELS, ["id", "source", "key", "backfilled"], [...channels.values()]);
  console.log(`検索 ${searches}回・新規 ${added}本・チャンネル追加 ${newChannels}・過去分 ${backfilled}・` +
    `削除 ${result.removed}本・載せない ${result.excluded}本・収録 ${result.output.length}本・API ${units}単位・` +
    `失敗 検索${searchFailed}件 チャンネル${channelFailed}件`);
}

main().catch(e => {
  console.error(`中止（何も書き換えていない）: ${e.message.replaceAll(KEY, "***")}・API ${units}単位`);
  process.exitCode = 1;
});
