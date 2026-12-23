# セミナー質問フォーム

セミナーごとに質問受付URL（QRコード）を発行し、会場やオンラインの参加者から質問を集めて、会場のスクリーンにカードで一覧表示するWebアプリです。

- 依存パッケージなし。Node.js 18 以上があれば `node server.js` だけで動きます。
- 質問・いいね!・設定の変更は、全員の画面にリアルタイムで反映されます（Server-Sent Events）。
- データは `data/db.json` に保存されます。

## 起動

```bash
node server.js          # http://localhost:3000
PORT=8080 node server.js
```

| 環境変数 | 既定値 | 内容 |
|---|---|---|
| `PORT` | `3000` | 待ち受けポート |
| `DATA_FILE` | `./data/db.json` | データの保存先 |

Docker の場合：`docker build -t seminar-qa . && docker run -p 3000:3000 -v $(pwd)/data:/data seminar-qa`

## 画面

| URL | 使う人 | 内容 |
|---|---|---|
| `/` | 主催者 | セミナー名を入れてURLを発行。このブラウザで作ったセミナーの一覧 |
| `/host/<id>#key=<主催者キー>` | 主催者（会場スクリーン） | 質問のカード一覧、QR表示、設定 |
| `/s/<id>` | 参加者 | 質問の投稿、いいね! |

主催者キーは最初に開いたときにブラウザに保存され、アドレスバーからは消えます（スクリーンに映っても漏れないように）。別のPCで開くときは「⚙ 設定 → 会場表示」のURLをコピーして使ってください。参加者には共有しないでください。

### 会場表示（主催者）

- 質問はカードで一覧表示。右側に参加者用QRコード。「QRを大きく表示」で全画面QR。
- カードをクリックすると大きな文字のモーダルで表示。`←` `→` で前後の質問、`Esc` で閉じる。
- **解決**：画面から消えます（設定パネルの「解決済みの質問」から戻せます）。
- **保留**：一覧に残り、黄色の枠と「保留」ラベルが付きます。もう一度押すと解除。
- **削除**（モーダル内）：不適切な投稿などを完全に削除します。

### 設定（⚙ 設定）

| 項目 | 既定 | 内容 |
|---|---|---|
| いいね!で上位表示 | オフ | オンにすると参加者がほかの人の質問を見て いいね! でき、多い順に並びます。オフのとき参加者には自分の質問だけが見えます |
| ユーザ名を表示 | オン | オフにすると名前の入力欄が消え、表示側にも名前が出ません |
| 質問受付期限 | 期限なし | **カウントダウン**：分数を決めて「開始」で締切まで計測。**日時指定（JST）**：締切の日時を日本時間で指定。締切を過ぎると参加者の投稿フォームが閉じます |

## 公開（本番運用）

参加者のスマホからアクセスできるよう、HTTPS の公開URLが必要です。データを残すため、`DATA_FILE` は永続ディスク上に置いてください。1台のサーバー（1プロセス）で動かす前提の作りで、数百人規模のセミナーなら問題ありません。

### Render で公開する

このリポジトリには Render の設定ファイル `render.yaml` が入っています。

1. [Render](https://render.com/) に GitHub アカウントでサインアップ / ログイン。
2. Dashboard の **New → Blueprint** を選び、このリポジトリを接続（初回は Render の GitHub App にリポジトリへのアクセスを許可）。
3. `render.yaml` の内容（Web サービス 1 つ + 1GB の永続ディスク）が表示されるので **Apply**。支払い方法の登録を求められたら登録。
4. 数分でデプロイが終わり、`https://seminar-qa-xxxx.onrender.com` のようなURLが発行されます。そのURLのトップからセミナーを作成。

以後は `main` ブランチに push するたびに自動で再デプロイされます。

**無料プランについて**：Render の無料 Web サービスは永続ディスクを付けられず、再起動・再デプロイ・15分アクセスがないときの休止のたびにデータが消えます。休止からの復帰にも約1分かかります。お試しなら `render.yaml` の `plan` を `free` にし、`disk` の項目を削除すれば動きますが、本番では有料プランを使ってください。料金は [Render の料金ページ](https://render.com/pricing) を参照。

### そのほか

Railway / Fly.io などの Node.js 対応ホスティングや社内サーバーでも、`node server.js` で動きます（`Dockerfile` もあります）。

## Zoom Apps として載せる場合

参加者ページ（`/s/<id>`）と会場表示はそのまま Zoom クライアント内のブラウザで表示できる作りにしてあります。Zoom が必須とするセキュリティヘッダー（Strict-Transport-Security / X-Content-Type-Options / Content-Security-Policy / Referrer-Policy）は全ページで返しています。CSP では Zoom Apps SDK（`https://appssdk.zoom.us`）の読み込みを許可済みです。

残りの作業：

1. Zoom App Marketplace で「Zoom App」を作成し、Home URL に公開URLを登録（ドメインを許可リストに追加）。
2. Zoom 内で開いたときに、主催者がセミナーを選び、参加者へ `sendAppInvitation` で招待を送る画面を追加。
3. 招待された参加者が開いたときに、該当セミナーの参加者ページへ移動する処理を追加。

参加者もアプリの追加（許可）が必要です。QR / URL からの参加は、Zoom アプリを入れない人向けに引き続き使えます。

参考：[Invite participants to use apps](https://developers.zoom.us/docs/zoom-apps/guides/invite-participants/) / [OWASP Headers](https://developers.zoom.us/docs/zoom-apps/security/owasp/)

## ライセンス

QRコード生成に [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)（MIT License, Copyright (c) 2009 Kazuhiko Arase）を `public/vendor/qrcode.js` に同梱しています。
