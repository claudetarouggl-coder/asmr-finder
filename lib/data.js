"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const file = p => path.join(ROOT, p);

// fallback は「ファイルが無い」ときだけ使う。壊れた JSON はそのまま落とす（上書きで消さないため）
function readJson(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file(p), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT" && fallback !== undefined) return fallback;
    throw e;
  }
}

// 一時ファイルに書いてから rename する（途中で落ちても元のファイルが残る）
function writeAtomic(p, text) {
  const dest = file(p);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest + ".tmp", text);
  fs.renameSync(dest + ".tmp", dest);
}

// 1行目が列名の TSV。fallback は readJson と同じ
function readTsv(p, fallback) {
  let text;
  try {
    text = fs.readFileSync(file(p), "utf8");
  } catch (e) {
    if (e.code === "ENOENT" && fallback !== undefined) return fallback;
    throw e;
  }
  const [head, ...rows] = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim());
  const cols = head.split("\t");
  return rows.map(r => {
    const cells = r.split("\t");
    return Object.fromEntries(cols.map((c, i) => [c, (cells[i] || "").trim()]));
  });
}

function writeTsv(p, cols, rows) {
  writeAtomic(p, [cols, ...rows.map(r => cols.map(c => r[c]))].map(cells => cells.join("\t") + "\n").join(""));
}

const readChannels = () => readTsv("data/channels.tsv");

module.exports = { ROOT, readJson, writeAtomic, readTsv, writeTsv, readChannels };
