# site11 声なし ASMR 動画の検索

Node 24。依存パッケージなし。API キーは `~/.claude/keys/youtube-asmr-index.txt`。仕様は `../SPEC.md`。

- 取得: `node fetch.js`（週1回以上。`data/cache/videos.json`）
- 試験: `node --test lib/tagger.test.js`
- ビルド: `node build.js`（画面の元は `web/`、出力は `docs/`）
- タグ付けの入力画面: `node tag-server.js` → http://127.0.0.1:8711/ （保存後は `node build.js`）
- 公開: `node deploy.js <リモートURL>`（`docs/` だけを gh-pages へ履歴1件で強制 push。`docs/` は main に入れない）
