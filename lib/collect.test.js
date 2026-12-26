"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { dayNumber, pickWords, addFound, channelsToAdd, hasAsmr, applyFetched, toHand, rotate } = require("./collect");

const rows = list => new Map(list.map(([id, channel, source]) => [id, { id, channel, source, first: "2026-01-01" }]));
const sources = videos => Object.fromEntries([...videos].map(([id, v]) => [id, v.source]));

test("通し日数は UTC の日付が変わるところで増える", () => {
  assert.strictEqual(dayNumber(86400000 - 1), 0);
  assert.strictEqual(dayNumber(86400000), 1);
});

test("ワード選び: days=1 は毎日、days=7 は7日に1回で行番号ごとにずれる", () => {
  const queries = [{ word: "daily", days: "1" }, { word: "w1", days: "7" }, { word: "w2", days: "7" }];
  const picked = Array.from({ length: 14 }, (_, day) => pickWords(queries, day, 30).run);
  assert.ok(picked.every(run => run.includes("daily")));
  const daysOf = word => picked.flatMap((run, day) => run.includes(word) ? [day] : []);
  assert.deepStrictEqual(daysOf("w1"), [6, 13]); // 行番号1: (day+1)%7==0
  assert.deepStrictEqual(daysOf("w2"), [5, 12]); // 行番号2
});

test("ワード選び: 上限を超えた分は回さず、どれかが分かる。days が不正ならエラー", () => {
  const queries = ["a", "b", "c"].map(word => ({ word, days: "1" }));
  assert.deepStrictEqual(pickWords(queries, 0, 2), { run: ["a", "b"], skipped: ["c"] });
  assert.throws(() => pickWords([{ word: "a", days: "" }], 0, 30));
});

test("検索で拾う: 新しい ID は s、c と x は s に上げる、h はそのまま", () => {
  const before = rows([["c1", "A", "c"], ["x1", "A", "x"], ["h1", "A", "h"]]);
  const found = ["c1", "x1", "h1", "n1"].map(id => ({ id, channel: "A" }));
  const after = addFound(before, found, "s", "2026-12-27");
  assert.deepStrictEqual(sources(after), { c1: "s", x1: "s", h1: "h", n1: "s" });
  assert.strictEqual(after.get("n1").first, "2026-12-27");
  assert.strictEqual(after.get("x1").first, "2026-01-01");
  assert.deepStrictEqual(sources(before), { c1: "c", x1: "x", h1: "h" });
});

test("チャンネルから拾う: 状態にある ID は変えない", () => {
  const after = addFound(rows([["x1", "A", "x"], ["s1", "A", "s"]]), ["x1", "s1", "n1"].map(id => ({ id, channel: "A" })), "c", "2026-12-27");
  assert.deepStrictEqual(sources(after), { x1: "x", s1: "s", n1: "c" });
});

test("チャンネルの対象化: s が2本以上だけ。c・h・x は数えず、登録済みは返さない", () => {
  const videos = rows([
    ["1", "two", "s"], ["2", "two", "s"],
    ["3", "one", "s"], ["4", "one", "c"], ["5", "one", "h"], ["6", "one", "x"],
    ["7", "other", "c"], ["8", "other", "h"], ["9", "other", "x"],
    ["10", "known", "s"], ["11", "known", "s"],
  ]);
  assert.deepStrictEqual(channelsToAdd(videos, new Map([["known", {}]])), ["two"]);
});

test("ASMR の判定: 題名かハッシュタグ。本文だけ・URL の中は当てない", () => {
  for (const title of ["asmr", "ASMR Tapping", "ＡＳＭＲ", "АСМР для сна", "асмр", "에이에스엠알", "エーエスエムアール", "ｴｰｴｽｴﾑｱｰﾙ"]) {
    assert.ok(hasAsmr(title, ""), title);
  }
  assert.ok(hasAsmr("sleep", "enjoy\n#asmr"));
  assert.ok(hasAsmr("sleep", "#ASMRsounds"));
  assert.ok(!hasAsmr("sleep", "best asmr video"));
  assert.ok(!hasAsmr("sleep", "https://example.com/#asmr"));
  assert.ok(!hasAsmr("sleep", undefined));
});

const item = (id, { title = "ASMR", duration = "PT10M", live = "none", details, channelId = "UC1" } = {}) => ({
  id,
  snippet: { title, description: "", publishedAt: "2026-12-01T00:00:00Z", channelId, channelTitle: "name", liveBroadcastContent: live },
  contentDetails: { duration },
  ...(details && { liveStreamingDetails: details }),
});

test("取り直しの反映", () => {
  const videos = rows([
    ["gone", "UC1", "s"], ["short", "UC1", "s"], ["over", "UC1", "h"], ["cNo", "UC1", "c"], ["sNo", "UC1", "s"],
    ["hNo", "UC1", "h"], ["live", "UC1", "h"], ["soon", "UC1", "h"], ["ended", "UC1", "h"], ["x1", "UC1", "x"],
  ]);
  const items = [
    item("short", { duration: "PT3M" }), item("over", { duration: "PT3M1S" }),
    item("cNo", { title: "cooking" }), item("sNo", { title: "cooking" }), item("hNo", { title: "cooking" }),
    item("live", { live: "live", duration: "P0D" }), item("soon", { details: { scheduledStartTime: "2027-01-01T00:00:00Z" } }),
    item("ended", { details: { actualEndTime: "2026-12-01T01:00:00Z" } }),
  ];
  const r = applyFetched(videos, items, new Map());
  assert.deepStrictEqual(sources(r.videos), { short: "x", over: "h", cNo: "x", sNo: "s", hNo: "h", ended: "h", x1: "x" });
  assert.deepStrictEqual(r.output.map(v => v.id), ["over", "sNo", "hNo", "ended"]);
  assert.deepStrictEqual([r.removed, r.excluded], [3, 2]);
  assert.strictEqual(r.videos.get("x1"), videos.get("x1"));
});

test("長さがまだ出ていない動画（配信の処理中）は、載せないにせず次の回に回す", () => {
  const videos = rows([["zero", "UC1", "s"]]);
  const r = applyFetched(videos, [item("zero", { duration: "P0D", details: { actualEndTime: "2026-12-01T01:00:00Z" } })], new Map());
  assert.deepStrictEqual(sources(r.videos), { zero: "s" });
  assert.deepStrictEqual(r.output, []);
  assert.deepStrictEqual([r.removed, r.excluded], [0, 0]);
});

test("channels.tsv に書いたチャンネル: c と x の行を h にする。s とほかのチャンネルは変えない", () => {
  const videos = rows([["1", "A", "c"], ["2", "A", "x"], ["3", "A", "s"], ["4", "B", "c"], ["5", "B", "x"]]);
  assert.deepStrictEqual(sources(toHand(videos, "A")), { 1: "h", 2: "h", 3: "s", 4: "c", 5: "x" });
  assert.deepStrictEqual(sources(videos), { 1: "c", 2: "x", 3: "s", 4: "c", 5: "x" });
});

test("チャンネルを見る順は日ごとに先頭をずらす（枠が足りない日に同じ末尾ばかり飛ばさない）", () => {
  assert.deepStrictEqual(rotate(["a", "b", "c"], 0), ["a", "b", "c"]);
  assert.deepStrictEqual(rotate(["a", "b", "c"], 1), ["b", "c", "a"]);
  assert.deepStrictEqual(rotate(["a", "b", "c"], 5), ["c", "a", "b"]);
  assert.deepStrictEqual(rotate([], 5), []);
});

test("出力の形と channelKey: 登録済みなら key、無ければ /channel/ の URL", () => {
  const videos = rows([["a", "UC1", "h"], ["b", "UC2", "s"]]);
  const r = applyFetched(videos, [item("a"), item("b", { channelId: "UC2" })], new Map([["UC1", { key: "https://www.youtube.com/@one" }]]));
  assert.deepStrictEqual(r.output[0], {
    id: "a", title: "ASMR", description: "", publishedAt: "2026-12-01T00:00:00Z", seconds: 600,
    channelId: "UC1", channelName: "name", channelKey: "https://www.youtube.com/@one", language: "",
  });
  assert.strictEqual(r.output[1].channelKey, "https://www.youtube.com/channel/UC2");
});
