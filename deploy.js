"use strict";
// docs/ だけを、履歴1件の孤立したコミットとして gh-pages へ強制 push する（消えた動画の題名を履歴に残さない）
// 使い方: node deploy.js <リモートURL>
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const remote = process.argv[2];
if (!remote || remote.startsWith("-")) {
  console.error("使い方: node deploy.js <リモートURL>");
  process.exit(1);
}
const docs = path.join(__dirname, "docs");
if (!fs.existsSync(path.join(docs, "data.json"))) throw new Error("docs/data.json が無い。先に node build.js");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "site11-deploy-"));
// コミットの名義は専用アカウントに固定する（全体設定の個人の名義を使わない）
const git = (...args) => execFileSync("git", [
  "-c", "user.name=claudetarouggl-coder",
  "-c", "user.email=claudetarouggl-coder@users.noreply.github.com",
  ...args,
], {
  cwd: tmp, stdio: "inherit",
  // GIT_DIR などが設定された場所から呼ばれても、一時フォルダ以外のリポジトリを触らない
  env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))),
});

try {
  fs.cpSync(docs, tmp, { recursive: true });
  git("init", "-q", "-b", "gh-pages");
  git("add", "-A");
  git("commit", "-q", "-m", "deploy");
  git("push", "--force", remote, "gh-pages");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
