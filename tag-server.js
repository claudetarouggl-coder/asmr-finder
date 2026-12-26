"use strict";
// 人が聴いてタグを付ける手元専用の画面。127.0.0.1 にだけ bind する
const fs = require("fs");
const http = require("http");
const path = require("path");
const { ROOT, readJson, writeAtomic, readChannels } = require("./lib/data");
const { tagVideo } = require("./lib/tagger");

const PORT = Number(process.env.PORT) || 8711;
const HOST = `127.0.0.1:${PORT}`;
const VOICES = ["none", "whisper", "talking"];

function queue() {
  const tagDefs = readJson("data/tags.json");
  const manual = readJson("data/manual-tags.json", {});
  const defaults = new Map(readChannels().map(c => [c.channel_url, c.default_voice]));
  const videos = readJson("data/cache/videos.json")
    .filter(v => !(manual[v.id] && (manual[v.id].checked || manual[v.id].hide)))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .map(v => {
      const r = tagVideo(v, tagDefs, defaults.get(v.channelKey), manual[v.id]);
      const auto = manual[v.id] ? tagVideo(v, tagDefs).tags : r.tags;
      return { id: v.id, title: v.title, channel: v.channelName, voice: r.voice, tags: r.tags, auto };
    });
  return { tags: tagDefs.filter(t => t.category !== "voice"), videos };
}

function save({ id, voice, add, remove, hide } = {}) {
  const known = new Set(readJson("data/tags.json").filter(t => t.category !== "voice").map(t => t.id));
  const validTags = list => Array.isArray(list) && list.every(t => known.has(t));
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(id)) return "動画IDが不正";
  if (hide !== undefined && typeof hide !== "boolean") return "hide が不正";
  // 「載せない」は声もタグも選ばずに保存する
  if (!hide && !VOICES.includes(voice)) return "声の区分が不正";
  if (!hide && (!validTags(add) || !validTags(remove))) return "タグが不正";
  const manual = readJson("data/manual-tags.json", {});
  const entry = hide ? { ...manual[id], hide: true, checked: true } : { add, remove, voice, checked: true };
  const next = { ...manual, [id]: entry };
  writeAtomic("data/manual-tags.json", JSON.stringify(next, null, 1) + "\n");
  return null;
}

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store", "Content-Security-Policy": "frame-ancestors 'none'" });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
}

const server = http.createServer((req, res) => {
  try {
    // Host を固定して、別のドメイン名を 127.0.0.1 に向ける攻撃（DNS rebinding）を防ぐ
    if (req.headers.host !== HOST) return send(res, 403, { error: "host" });
    if (req.method === "GET" && req.url === "/") {
      return send(res, 200, fs.readFileSync(path.join(ROOT, "tag-page.html"), "utf8"), "text/html");
    }
    if (req.method === "GET" && req.url === "/api/queue") return send(res, 200, queue());
    if (req.method !== "POST" || req.url !== "/api/save") return send(res, 404, { error: "not found" });
    if (req.headers.origin !== `http://${HOST}`) return send(res, 403, { error: "origin" });

    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 10000) req.destroy();
    });
    req.on("end", () => {
      let input;
      try {
        input = JSON.parse(body) || {};
      } catch {
        return send(res, 400, { error: "JSON が不正" });
      }
      try {
        const error = save(input);
        send(res, error ? 400 : 200, error ? { error } : { ok: true });
      } catch (e) {
        console.error(e);
        send(res, 500, { error: e.message });
      }
    });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: e.message });
  }
});

server.listen(PORT, "127.0.0.1", () => console.log(`http://${HOST}/`));
