"use strict";
// 題名・説明文と data/tags.json の語を照合してタグを付ける（voice-whisper・voice-talking の語は「声あり」の手がかり）

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cache = new Map();

// ラテン文字の語は前後がラテン文字・数字でない所だけに当てる（"tap" を "tape" "laptop" に当てない）。
// 日本語などは区切りが無いので部分一致。語中の空白は "no-talking" "notalking" にも当てる
function wordRe(word) {
  let re = cache.get(word);
  if (!re) {
    const body = escapeRe(word).replace(/ /g, "[\\s\\-_]*");
    const edge = "[\\p{Script=Latin}\\p{N}]";
    re = new RegExp(/\p{Script=Latin}/u.test(word) ? `(?<!${edge})${body}(?!${edge})` : body, "iu");
    cache.set(word, re);
  }
  return re;
}

function lengthId(seconds) {
  if (seconds < 600) return "len-10";
  if (seconds < 1800) return "len-30";
  if (seconds < 3600) return "len-60";
  return "len-long";
}

function tagVideo(video, tagDefs, channelDefault, manual) {
  const title = video.title.normalize("NFKC");
  const description = (video.description || "").normalize("NFKC").replace(/https?:\/\/\S+/g, " ");
  const hit = (def, text) => !!def && def.match.some(w => wordRe(w).test(text));
  const def = id => tagDefs.find(d => d.id === id);

  // 音・物は説明文の本文に当てない（定型文の語を拾うため）。題名とハッシュタグだけ
  const tagText = [title, ...(description.match(/#[\p{L}\p{M}\p{N}_]+/gu) || [])].join("\n");
  let tags = tagDefs.filter(d => d.category !== "voice" && hit(d, tagText)).map(d => d.id);

  // 声も題名とハッシュタグだけで決める（説明文の本文は「後半は声なし」や別の動画の題名を拾う）。
  // 「no talking」などの語句を取り除いた残りに声ありの語があれば、決めずに未確認のままにする
  let voice = null, voiceBasis = null;
  const none = def("voice-none");
  const rest = none ? none.match.reduce((t, w) => t.replace(new RegExp(wordRe(w).source, "giu"), " "), tagText) : tagText;
  if (!hit(def("voice-whisper"), rest) && !hit(def("voice-talking"), rest)) {
    if (hit(none, tagText)) [voice, voiceBasis] = ["none", "title"];
    else if (channelDefault === "none") [voice, voiceBasis] = ["none", "channel"];
  }

  if (manual) {
    if (manual.voice) [voice, voiceBasis] = [manual.voice, "manual"];
    const remove = new Set(manual.remove || []);
    tags = [...new Set([...tags, ...(manual.add || [])])].filter(id => !remove.has(id));
  }
  return { tags, voice, voiceBasis, len: lengthId(video.seconds) };
}

module.exports = { tagVideo };
