"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { tagVideo } = require("./tagger");
const tagDefs = require("../data/tags.json");

const video = (title, extra = {}) => ({ title, description: "", seconds: 700, ...extra });
const run = (v, channelDefault = "", manual) => tagVideo(v, tagDefs, channelDefault, manual);

test("題名の語でタグが付く（大文字小文字を区別しない）", () => {
  assert.deepStrictEqual(run(video("ASMR TAPPING")).tags, ["tapping"]);
  assert.ok(run(video("Tap, tap")).tags.includes("tapping"));
});

test("音・物のタグ: 説明文は本文に当てず、ハッシュタグには当てる", () => {
  assert.deepStrictEqual(run(video("ASMR", { description: "please drink water" })).tags, []);
  assert.deepStrictEqual(run(video("ASMR", { description: "sleep well\n#tapping #kineticsand" })).tags.sort(), ["kinetic-sand", "tapping"]);
});

test("声の区分: 題名に声の語があれば、説明文や既定からは声なしにしない", () => {
  for (const title of ["ASMR Whispering", "ASMR soft spoken", "ASMR Doctor Roleplay", "ASMR role play", "【ASMR】囁き", "ASMR 속삭임"]) {
    const r = run(video(title, { description: "my no talking videos" }), "none");
    assert.deepStrictEqual([r.voice, r.voiceBasis], [null, null], title);
  }
});

test("声の区分: 「no 〜」の語句だけなら voice-none、声ありの語も残るなら未確認", () => {
  for (const title of ["ASMR no talking, no whisper", "ASMR No Talking, No Whispering"]) {
    const r = run(video(title));
    assert.deepStrictEqual([r.voice, r.voiceBasis], ["none", "title"], title);
  }
  for (const title of ["ASMR (No Talking) after whisper intro", "[Whispering + No Talking]", "with Talking & No Talking", "No Whispering, Soft Spoken"]) {
    const r = run(video(title), "none");
    assert.deepStrictEqual([r.voice, r.voiceBasis], [null, null], title);
  }
});

test("声の区分: 説明文の本文は使わない（別の動画の紹介や「後半は声なし」を拾うため）", () => {
  const description = "soothing whispers in the first half. For No-Talking skip to 1:03:39\nPrevious Upload: Brushing (No Talking)";
  const r = run(video("ASMR sleep", { description }));
  assert.deepStrictEqual([r.voice, r.voiceBasis], [null, null]);
});

test("短い語は別の語の一部に当たらない", () => {
  assert.ok(!run(video("Sticky tape on my laptop")).tags.includes("tapping"));
  assert.ok(!run(video("Nice sandwich")).tags.includes("ice"));
  assert.ok(!run(video("Nice sandwich")).tags.includes("kinetic-sand"));
});

test("日本語・韓国語の語で付く", () => {
  const tags = run(video("【ASMR】耳かきとスライム 귀청소")).tags;
  assert.ok(tags.includes("ear-cleaning"));
  assert.ok(tags.includes("slime"));
});

test("声の区分: 題名か説明文のハッシュタグの語は title", () => {
  for (const v of [video("ASMR No Talking"), video("ASMR (no-talking)"), video("ASMR", { description: "enjoy\n#notalking #asmr" })]) {
    const r = run(v);
    assert.deepStrictEqual([r.voice, r.voiceBasis], ["none", "title"]);
  }
});

test("声の区分: 語が無くチャンネル既定が none なら channel、どちらも無ければ未確認", () => {
  const byChannel = run(video("ASMR sleep"), "none");
  assert.deepStrictEqual([byChannel.voice, byChannel.voiceBasis], ["none", "channel"]);
  const unknown = run(video("ASMR sleep"));
  assert.deepStrictEqual([unknown.voice, unknown.voiceBasis], [null, null]);
  assert.ok(!unknown.tags.some(t => t.startsWith("voice-")));
});

test("manual: voice は置き換え、add は足し、remove は外す", () => {
  const r = run(video("ASMR tapping slime no talking"), "none",
    { voice: "whisper", add: ["soap", "slime"], remove: ["tapping"], checked: true });
  assert.deepStrictEqual([r.voice, r.voiceBasis], ["whisper", "manual"]);
  assert.deepStrictEqual(r.tags.sort(), ["slime", "soap"]);
});

test("長さの区分の境界", () => {
  const cases = [[599, "len-10"], [600, "len-30"], [1799, "len-30"], [1800, "len-60"], [3599, "len-60"], [3600, "len-long"]];
  for (const [seconds, len] of cases) assert.strictEqual(run(video("x", { seconds })).len, len, String(seconds));
});

test("tags.json: id は一意で英小文字とハイフン、表示名は ja と en", () => {
  assert.strictEqual(new Set(tagDefs.map(d => d.id)).size, tagDefs.length);
  for (const d of tagDefs) {
    assert.match(d.id, /^[a-z]+(-[a-z]+)*$/);
    assert.ok(d.names.ja && d.names.en, d.id);
    assert.ok(["sound", "voice", "item"].includes(d.category), d.id);
  }
});
