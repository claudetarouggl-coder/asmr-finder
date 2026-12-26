"use strict";
// fetch.js の判断の部分（API は呼ばない）。videos は Map(id → {id, channel, source, first})、
// channels は Map(チャンネルID → {id, source, key, backfilled})。source の意味は fetch.js の先頭

// この秒数以下は収録しない（YouTube のショートは最長3分）
const MAX_SHORT_SECONDS = 180;
// この本数以上を検索で拾ったチャンネルは過去分も取る
const MIN_SEARCH_HITS = 2;

const channelUrl = id => `https://www.youtube.com/channel/${id}`;
// 通し日数（UTC）
const dayNumber = ms => Math.floor(ms / 86400000);

// days=N のワードは N 日に1回。行番号を足して、回る日をワードごとにずらす
function pickWords(queries, day, limit) {
  const due = queries.filter((q, i) => {
    const days = Number(q.days);
    if (!q.word || !Number.isInteger(days) || days < 1) throw new Error(`queries.tsv の ${i + 2} 行目が不正`);
    return (day + i) % days === 0;
  }).map(q => q.word);
  return { run: due.slice(0, limit), skipped: due.slice(limit) };
}

// found は {id, channel} の列。状態に無い ID を source で足す。
// 検索（source "s"）で出た "c" と "x" の ID は "s" に上げる
function addFound(videos, found, source, today) {
  const next = new Map(videos);
  for (const { id, channel } of found) {
    const old = next.get(id);
    if (!old) next.set(id, { id, channel, source, first: today });
    else if (source === "s" && (old.source === "c" || old.source === "x")) next.set(id, { ...old, source: "s" });
  }
  return next;
}

// 自動で足したチャンネルを channels.tsv に書いたとき。ASMR の条件で載せないにした分も取り直しに戻す
// （ショートは次の取り直しでまた x になる）
function toHand(videos, channelId) {
  return new Map([...videos].map(([id, v]) =>
    [id, v.channel === channelId && (v.source === "c" || v.source === "x") ? { ...v, source: "h" } : v]));
}

// 見る順の先頭を日ごとにずらす
function rotate(list, day) {
  const start = list.length ? day % list.length : 0;
  return [...list.slice(start), ...list.slice(0, start)];
}

function channelsToAdd(videos, channels) {
  const hits = new Map();
  for (const v of videos.values()) {
    if (v.source === "s") hits.set(v.channel, (hits.get(v.channel) || 0) + 1);
  }
  return [...hits].filter(([id, n]) => n >= MIN_SEARCH_HITS && !channels.has(id)).map(([id]) => id);
}

// 題名かハッシュタグだけを見る（説明文の本文は定型文の語を拾う）
function hasAsmr(title, description) {
  const tags = (description || "").normalize("NFKC").replace(/https?:\/\/\S+/g, " ").match(/#[\p{L}\p{M}\p{N}_]+/gu) || [];
  return /asmr|асмр|에이에스엠알|エーエスエムアール/iu.test([title.normalize("NFKC"), ...tags].join("\n"));
}

function seconds(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || "");
  if (!m) return 0;
  const [d, h, min, s] = m.slice(1).map(v => Number(v || 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

// items は、x 以外の全 ID を videos.list で取った結果
function applyFetched(videos, items, channels) {
  const byId = new Map(items.map(v => [v.id, v]));
  const next = new Map();
  const output = [];
  let removed = 0, excluded = 0;
  for (const row of videos.values()) {
    if (row.source === "x") {
      next.set(row.id, row);
      continue;
    }
    const v = byId.get(row.id);
    // 返ってこない（削除・非公開）と配信中・配信予定は状態から消す。配信は次の回にまた拾える
    if (!v || v.snippet.liveBroadcastContent !== "none" ||
      (v.liveStreamingDetails && !v.liveStreamingDetails.actualEndTime)) {
      removed++;
      continue;
    }
    const sec = seconds(v.contentDetails.duration);
    // 長さがまだ出ていない（配信の処理中など）。載せないにすると戻らないので、次の回に判定する
    if (!sec) {
      next.set(row.id, row);
      continue;
    }
    if (sec <= MAX_SHORT_SECONDS || (row.source === "c" && !hasAsmr(v.snippet.title, v.snippet.description))) {
      excluded++;
      next.set(row.id, { ...row, source: "x" });
      continue;
    }
    next.set(row.id, row);
    const channelId = v.snippet.channelId;
    output.push({
      id: v.id,
      title: v.snippet.title,
      description: v.snippet.description,
      publishedAt: v.snippet.publishedAt,
      seconds: sec,
      channelId,
      channelName: v.snippet.channelTitle,
      channelKey: channels.has(channelId) ? channels.get(channelId).key : channelUrl(channelId),
      language: v.snippet.defaultAudioLanguage || v.snippet.defaultLanguage || "",
    });
  }
  return { videos: next, output, removed, excluded };
}

module.exports = { channelUrl, dayNumber, pickWords, addFound, channelsToAdd, hasAsmr, applyFetched, toHand, rotate };
