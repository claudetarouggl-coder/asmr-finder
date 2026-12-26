# site11 声なし ASMR 動画の検索

Node 24。依存パッケージなし。API キーは `~/.claude/keys/youtube-asmr-index.txt`。仕様は `../SPEC.md`。

- 集め方: `data/queries.tsv` の検索ワード（`days` 日に1回）で新着を拾い、2本以上拾ったチャンネルと `data/channels.tsv` のチャンネルは過去分（300本まで）も取る
- 取得: `node fetch.js`（検索もチャンネルの新着確認もせず、覚えている動画の取り直しだけ。状態が空の初回だけチャンネルも見る。`data/cache/videos.json` と `data/state/`）。検索（`--search`）は Actions の定期実行だけで行う
- 状態: `data/state/`（main には入れず、`state` ブランチに置く）。手元に持ってくるには `git fetch origin state` のあと `mkdir -p data/state`、`git show FETCH_HEAD:videos.tsv > data/state/videos.tsv`、`git show FETCH_HEAD:channels.tsv > data/state/channels.tsv`
- 試験: `node --test "lib/*.test.js"`
- ビルド: `node build.js`（画面の元は `web/`、出力は `docs/`）
- タグ付けの入力画面: `node tag-server.js` → http://127.0.0.1:8711/ （ポートは環境変数 `PORT` で変えられる。保存後は `node build.js`）
- 公開: main に push すると GitHub Actions（`.github/workflows/refresh.yml`）が取得・ビルドして Pages に出す。毎日の定期実行もある（手動実行は `search` に回すワード数を入れると検索する）。`docs/` は git に入れない（消えた動画の題名を履歴に残さないため）。Actions 側のキーはリポジトリの秘密情報 `YT_API_KEY`
