"use strict";
// 絞り込みの関数は画面に依存しない（Node からも呼べる）
const PAGE = 50;
const LEN_IDS = ["len-10", "len-30", "len-60", "len-long"];
const VOICES = ["unknown", "none", "whisper", "talking"]; // data.json の k の順

const emptyState = () => ({ in: [], ex: [], len: "", voice: "", ch: "", q: "", old: false });

function filterVideos(data, st) {
  const idx = new Map(data.t.map((t, i) => [t.id, i]));
  const want = st.in.map(id => idx.get(id)).filter(n => n !== undefined);
  const no = st.ex.map(id => idx.get(id)).filter(n => n !== undefined);
  const q = st.q.trim().normalize("NFKC").toLowerCase();
  const out = data.v.filter(v =>
    want.every(n => v.g.includes(n)) &&
    !no.some(n => v.g.includes(n)) &&
    (!st.len || LEN_IDS[v.l] === st.len) &&
    (!st.voice || VOICES[v.k] === st.voice) &&
    (!st.ch || data.c[v.c].k === st.ch) &&
    (!q || v.t.normalize("NFKC").toLowerCase().includes(q)));
  return out.sort((a, b) => (st.old ? a.p - b.p : b.p - a.p));
}

function toHash(st) {
  const p = new URLSearchParams();
  if (st.in.length) p.set("in", st.in.join(","));
  if (st.ex.length) p.set("ex", st.ex.join(","));
  for (const k of ["len", "voice", "ch", "q"]) if (st[k]) p.set(k, st[k]);
  if (st.old) p.set("s", "old");
  return p.toString();
}

function fromHash(hash) {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const list = k => (p.get(k) || "").split(",").filter(Boolean);
  return {
    in: list("in"), ex: list("ex"), len: p.get("len") || "", voice: p.get("voice") || "",
    ch: p.get("ch") || "", q: p.get("q") || "", old: p.get("s") === "old",
  };
}

if (typeof module !== "undefined") module.exports = { filterVideos, toHash, fromHash, emptyState };

const TEXT = {
  ja: {
    title: "声なし ASMR 動画の検索", search: "題名", voice: "声", length: "長さ", channel: "チャンネル", sort: "並び順",
    reset: "条件を消す", more: "さらに表示", source: "動画は YouTube に掲載されているものです。",
    terms: "YouTube 利用規約", privacy: "Google プライバシーポリシー", all: "すべて", newest: "新しい順", oldest: "古い順",
    count: n => `${n}本`, sound: "音", item: "道具・素材", inc: "含む", exc: "除く", loadError: "読み込めませんでした",
    none: "声なし", whisper: "囁きあり", talking: "地声あり", unknown: "未確認",
    "len-10": "10分未満", "len-30": "10〜30分", "len-60": "30〜60分", "len-long": "60分以上",
  },
  en: {
    title: "No-talking ASMR finder", search: "Title", voice: "Voice", length: "Length", channel: "Channel", sort: "Sort",
    reset: "Clear", more: "Show more", source: "All videos are hosted on YouTube.",
    terms: "YouTube Terms of Service", privacy: "Google Privacy Policy", all: "All", newest: "Newest", oldest: "Oldest",
    count: n => `${n} videos`, sound: "Sounds", item: "Items", inc: "included", exc: "excluded", loadError: "Failed to load",
    none: "No talking", whisper: "Whispering", talking: "Talking", unknown: "Unchecked",
    "len-10": "Under 10 min", "len-30": "10–30 min", "len-60": "30–60 min", "len-long": "60 min or more",
  },
};

function start(data) {
  const $ = id => document.getElementById(id);
  const el = (tag, text, attrs = {}) => {
    const e = document.createElement(tag);
    if (text) e.textContent = text;
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  let lang = localStorage.getItem("lang");
  if (!TEXT[lang]) lang = navigator.language.startsWith("ja") ? "ja" : "en";
  // URL から来た値のうち、知らないタグ・区分・チャンネルは捨てる
  const tagIds = new Set(data.t.map(t => t.id));
  const known = st => ({
    ...st, in: st.in.filter(id => tagIds.has(id)), ex: st.ex.filter(id => tagIds.has(id)),
    len: LEN_IDS.includes(st.len) ? st.len : "", voice: VOICES.includes(st.voice) ? st.voice : "",
    ch: data.c.some(c => c.k === st.ch) ? st.ch : "",
  });
  let state = known(fromHash(location.hash));
  let shown = PAGE;
  let result = [];
  let loading = data.f.length > 1; // 残りの動画ファイルを読んでいる間
  let failed = false;
  const tagButtons = [];

  function fillSelect(id, options) {
    $(id).replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  }

  // 言語が変わったときだけ作り直す部分
  function buildControls() {
    const t = TEXT[lang];
    document.documentElement.lang = lang;
    document.title = t.title;
    for (const e of document.querySelectorAll("[data-i18n]")) e.textContent = t[e.dataset.i18n];
    for (const b of document.querySelectorAll("[data-lang]")) b.setAttribute("aria-pressed", String(b.dataset.lang === lang));
    fillSelect("voice", [["", t.all], ...["none", "whisper", "talking", "unknown"].map(v => [v, t[v]])]);
    fillSelect("len", [["", t.all], ...LEN_IDS.map(v => [v, t[v]])]);
    fillSelect("ch", [["", t.all], ...data.c.map(c => [c.k, c.n]).sort((a, b) => a[1].localeCompare(b[1], lang))]);
    fillSelect("sort", [["new", t.newest], ["old", t.oldest]]);
    tagButtons.length = 0;
    $("tags").replaceChildren(...["sound", "item"].map(category => {
      const set = el("fieldset");
      set.append(el("legend", t[category]));
      data.t.forEach((tag, i) => {
        if (tag.c !== category) return;
        const button = el("button", "", { type: "button" });
        const count = el("small");
        button.append(tag[lang], count);
        button.addEventListener("click", () => cycle(tag.id));
        tagButtons.push({ button, count, tag, i });
        set.append(button);
      });
      return set;
    }));
  }

  // 解除 → 含む → 除く → 解除
  function cycle(id) {
    if (state.in.includes(id)) state = { ...state, in: state.in.filter(x => x !== id), ex: [...state.ex, id] };
    else if (state.ex.includes(id)) state = { ...state, ex: state.ex.filter(x => x !== id) };
    else state = { ...state, in: [...state.in, id] };
    update();
  }

  function card(v) {
    const t = TEXT[lang];
    const url = `https://www.youtube.com/watch?v=${encodeURIComponent(v.i)}`;
    const link = { href: url, target: "_blank", rel: "noopener" };
    const li = el("li");
    const thumb = el("a", "", { ...link, tabindex: "-1" });
    thumb.append(el("img", "", {
      src: `https://i.ytimg.com/vi/${encodeURIComponent(v.i)}/mqdefault.jpg`,
      alt: v.t, loading: "lazy", width: "320", height: "180",
    }));
    const h = Math.floor(v.s / 3600), m = Math.floor(v.s / 60) % 60, s = String(v.s % 60).padStart(2, "0");
    const length = h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
    const date = new Date(v.p * 1000).toLocaleDateString(lang);
    const tags = [t[VOICES[v.k]], ...v.g.map(i => data.t[i][lang])];
    li.append(thumb, el("a", v.t, { ...link, class: "title" }),
      el("div", `${data.c[v.c].n} · ${date} · ${length}`, { class: "meta" }),
      el("div", tags.join(" / "), { class: "chips" }));
    return li;
  }

  function renderList(from) {
    const cards = result.slice(from, shown).map(card);
    if (from) $("list").append(...cards);
    else $("list").replaceChildren(...cards);
    $("more").hidden = shown >= result.length;
  }

  // keep: 動画が後から届いたとき。表示済みの件数と一覧を保つ
  function update(keep) {
    const t = TEXT[lang];
    result = filterVideos(data, state);
    if (!keep) shown = PAGE;
    const counts = new Array(data.t.length).fill(0);
    for (const v of result) for (const i of v.g) counts[i]++;
    for (const { button, count, tag, i } of tagButtons) {
      const mode = state.in.includes(tag.id) ? "true" : state.ex.includes(tag.id) ? "mixed" : "false";
      button.setAttribute("aria-pressed", mode);
      const note = mode === "true" ? ` (${t.inc})` : mode === "mixed" ? ` (${t.exc})` : "";
      button.setAttribute("aria-label", `${tag[lang]}${note} ${t.count(counts[i])}`);
      count.textContent = counts[i];
    }
    for (const k of ["voice", "len", "ch"]) $(k).value = state[k];
    $("sort").value = state.old ? "old" : "new";
    if ($("q").value !== state.q) $("q").value = state.q;
    $("count").textContent = t.count(result.length) + (failed ? ` · ${t.loadError}` : loading ? "…" : "");
    // 後から届くのは古い動画なので、新しい順なら表示済みの並びは変わらない。足りない分だけ足す
    renderList(keep && !state.old ? $("list").children.length : 0);
    const hash = toHash(state);
    history.replaceState(null, "", hash ? `#${hash}` : location.pathname + location.search);
  }

  $("filters").addEventListener("submit", e => e.preventDefault());
  for (const k of ["voice", "len", "ch"]) {
    $(k).addEventListener("change", () => { state = { ...state, [k]: $(k).value }; update(); });
  }
  $("sort").addEventListener("change", () => { state = { ...state, old: $("sort").value === "old" }; update(); });
  $("q").addEventListener("input", () => { state = { ...state, q: $("q").value }; update(); });
  $("reset").addEventListener("click", () => { state = emptyState(); update(); });
  $("more").addEventListener("click", () => { const from = shown; shown += PAGE; renderList(from); });
  for (const b of document.querySelectorAll("[data-lang]")) {
    b.addEventListener("click", () => {
      lang = b.dataset.lang;
      localStorage.setItem("lang", lang);
      buildControls();
      update();
    });
  }
  window.addEventListener("hashchange", () => { state = known(fromHash(location.hash)); update(); });

  buildControls();
  update();
  return {
    add(rows) { data.v = data.v.concat(rows); update(true); },
    end(ok) { loading = false; failed = !ok; update(true); },
  };
}

if (typeof document !== "undefined") {
  const load = (url, opts) => fetch(url, opts).then(res => { if (!res.ok) throw new Error(res.status); return res.json(); });
  // data.json は毎回確かめる（古いものが残ると、公開し直して消えた動画ファイルを取りに行く）
  load("data.json", { cache: "no-cache" })
    .then(async data => {
      // 定期の取り直しが止まって30日を超えたら出さない（YouTube の API データの決まり）
      if (Date.now() / 1000 - data.d > 30 * 86400) throw new Error("stale data");
      // 動画は新しい順に分かれている。最初の1つで表示を始め、残りは後から足す
      data.v = data.f.length ? await load(data.f[0]) : [];
      const page = start(data);
      try {
        for (const f of data.f.slice(1)) page.add(await load(f));
        page.end(true);
      } catch (e) {
        console.error(e);
        page.end(false);
      }
    })
    .catch(e => {
      console.error(e);
      document.getElementById("count").textContent = TEXT[navigator.language.startsWith("ja") ? "ja" : "en"].loadError;
    });
}
