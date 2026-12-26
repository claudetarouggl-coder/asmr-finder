# site11 声なし ASMR 動画の検索

Node 24。依存パッケージなし。API キーは `~/.claude/keys/youtube-asmr-index.txt`。仕様は `../SPEC.md`。

- 取得: `node fetch.js`（週1回以上。`data/cache/videos.json`）
- 試験: `node --test lib/tagger.test.js`
- ビルド: `node build.js`（画面の元は `web/`、出力は `docs/`）
- タグ付けの入力画面: `node tag-server.js` → http://127.0.0.1:8711/ （保存後は `node build.js`）
- 公開: main に push すると GitHub Actions（`.github/workflows/refresh.yml`）が取得・ビルドして Pages に出す。週2回の定期実行もある。`docs/` は git に入れない（消えた動画の題名を履歴に残さないため）。Actions 側のキーはリポジトリの秘密情報 `YT_API_KEY`
