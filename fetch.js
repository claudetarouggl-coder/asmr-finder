"use strict";
// data/channels.tsv のチャンネルの動画を YouTube Data API v3 で取り直し、data/cache/videos.json に書く
const fs = require("fs");
const os = require("os");
const path = require("path");
const { readChannels, writeAtomic } = require("./lib/data");

// ponytail: 1チャンネルは新しい順に300本まで（ショートも数に含む）。全部取るならこの値を Infinity にする
const MAX_PER_CHANNEL = 300;
// この秒数以下は収録しない（YouTube のショートは最長3分）
const MAX_SHORT_SECONDS = 180;
// キーは環境変数（GitHub Actions の秘密情報）か、手元のリポジトリの外のファイルから読む
const KEY = (process.env.GITHUB_ACTIONS ? process.env.YT_API_KEY || "" :
  fs.readFileSync(path.join(os.homedir(), ".claude/keys/youtube-asmr-index.txt"), "utf8")).trim();
if (!KEY) throw new Error("YouTube の API キーが無い（Actions では秘密情報 YT_API_KEY）");

let units = 0; // list 系は1回1単位

// URL にはキーが入るので、URL を含む値は出力しない
async function api(resource, params) {
  units++;
  const url = `https://www.googleapis.com/youtube/v3/${resource}?${new URLSearchParams({ ...params, key: KEY })}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  const body = await res.json();
  if (!res.ok) {
    const err = body.error || {};
    const reason = (err.errors || []).map(e => e.reason).join(",");
    throw new Error(`${resource} ${res.status} ${reason}: ${err.message}`.replaceAll(KEY, "***"));
  }
  return body;
}

function seconds(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || "");
  if (!m) return 0;
  const [d, h, min, s] = m.slice(1).map(v => Number(v || 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

async function fetchChannel(ch) {
  const byId = /\/channel\/(UC[\w-]{22})/.exec(ch.channel_url);
  const found = await api("channels", {
    part: "snippet,contentDetails",
    ...(byId ? { id: byId[1] } : { forHandle: ch.handle }),
  });
  const item = found.items && found.items[0];
  if (!item) throw new Error("チャンネルが見つからない");

  const ids = [];
  let pageToken = "";
  do {
    const page = await api("playlistItems", {
      part: "contentDetails", maxResults: "50",
      playlistId: item.contentDetails.relatedPlaylists.uploads,
      ...(pageToken && { pageToken }),
    });
    ids.push(...page.items.map(i => i.contentDetails.videoId));
    pageToken = page.nextPageToken;
    if (!page.items.length) break; // 空のページが続いても回り続けない
  } while (pageToken && ids.length < MAX_PER_CHANNEL);
  ids.length = Math.min(ids.length, MAX_PER_CHANNEL);

  const videos = [];
  for (let i = 0; i < ids.length; i += 50) {
    const page = await api("videos", {
      part: "snippet,contentDetails,liveStreamingDetails", id: ids.slice(i, i + 50).join(","),
    });
    for (const v of page.items) {
      const sec = seconds(v.contentDetails.duration);
      const live = v.snippet.liveBroadcastContent !== "none" ||
        (v.liveStreamingDetails && !v.liveStreamingDetails.actualEndTime);
      if (sec <= MAX_SHORT_SECONDS || live) continue;
      videos.push({
        id: v.id,
        title: v.snippet.title,
        description: v.snippet.description,
        publishedAt: v.snippet.publishedAt,
        seconds: sec,
        channelId: item.id,
        channelName: item.snippet.title,
        channelKey: ch.channel_url, // channels.tsv の行との対応
        language: v.snippet.defaultAudioLanguage || v.snippet.defaultLanguage || "",
      });
    }
  }
  return videos;
}

async function main() {
  const channels = readChannels();
  const videos = new Map();
  let failed = 0;
  for (const ch of channels) {
    try {
      const got = await fetchChannel(ch);
      got.forEach(v => videos.set(v.id, v));
      console.log(`${ch.handle || ch.channel_url}: ${got.length}本`);
    } catch (e) {
      failed++;
      const cause = e.cause && e.cause.code ? ` (${e.cause.code})` : "";
      console.error(`失敗 ${ch.name || ch.handle}: ${e.message.replaceAll(KEY, "***")}${cause}`);
    }
  }
  // 1件でも失敗したら前回の分を残す（一部だけで上書きすると、失敗したチャンネルが公開サイトから消える）。
  // チャンネルが本当に無くなったときは channels.tsv から外して走らせ直す
  if (videos.size && !failed) writeAtomic("data/cache/videos.json", JSON.stringify([...videos.values()]));
  else console.error("失敗があったので videos.json は書き換えていない");
  console.log(`チャンネル ${channels.length - failed}/${channels.length}・動画 ${videos.size}本・API 約${units}単位・失敗 ${failed}件`);
  if (failed || !videos.size) process.exitCode = 1;
}

main();
