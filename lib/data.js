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

function readChannels() {
  const [head, ...rows] = fs.readFileSync(file("data/channels.tsv"), "utf8")
    .replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim());
  const cols = head.split("\t");
  return rows.map(r => {
    const cells = r.split("\t");
    return Object.fromEntries(cols.map((c, i) => [c, (cells[i] || "").trim()]));
  });
}

module.exports = { ROOT, readJson, writeAtomic, readChannels };
