# Kura

自分の言葉と、返し方の記録をもとに、一緒に考えるAIのアプリ(PWA)です。1人で使うために作っています。自分のCloudflareアカウントに置いて動かします。

- **話す**: 答えを1つ置き、自分で壊してみて、作り直してから返します。前の会話から読み取った、あなたの考えの進め方を使います
- **考え方が積み重なる**: 普通に話すだけで、裏で「どの言葉で止まり、どう考えて、その返しになったか」を、型の名前と一緒に読み取ります。言い切りの強さは原文に合わせます。会話で使うほか、自分用のモデルを学習するときの教材の形にもなっています
- **頼む**: 検索、ページを開いて操作、計算、レポートや表やスライドのファイル作りまで、画面を閉じても裏で進めます
- **自分の見方を渡す**: 頼みごとに関わる自分の過去の言葉だけを選び、原文のまま手がかりにします
- **声で話す**: 電話のように話せます。話した言葉は文字で残ります

- **道具を自分で増やす**: 足りない公開データの取り方を、エージェントが調べてプログラムにし、動いたものだけを覚えます。密閉した場所で動き、決めた相手から読むことしかできません
- **アプリを作って、その場で使う**: 作ったHTMLはKuraの中で動きます。会話や記憶には触れず、入力した内容は端末の間でそろいます
- **通訳する、見ながら話す**: 日本語と18の言葉を両方向に訳します。通話中にカメラで見せて聞けます

無料枠のあるAI(Google Gemini、Cloudflare Workers AI)で動きます。ChatGPTの契約があれば、OpenAIの公式の仕組みでGPTも使えます。

## 自分のところで動かす

要るもの: Node.js 22以上、[Cloudflare](https://dash.cloudflare.com/)の無料アカウント、[Google AI Studio](https://aistudio.google.com/apikey)のキー(支払い方法を登録しないプロジェクトのもの)。

```
npm install
cp wrangler.example.jsonc wrangler.jsonc
npm run db
npm run dev
```

`http://127.0.0.1:8799/` を開き、画面の「設定」でGeminiのキーを登録します。

自分専用のアドレスで使うとき:

```
npx wrangler d1 create kura                        # 出てきた database_id を wrangler.jsonc に書く
npx wrangler d1 migrations apply kura --remote
npx wrangler secret put APP_TOKEN                  # 16文字以上の、推測されない文字
npx wrangler deploy
```

Googleログインにするときは、Google CloudでOAuthのクライアントIDを作り、`GOOGLE_CLIENT_ID` を `wrangler.jsonc` に書き、使ってよいアカウントを `npx wrangler secret put ALLOWED_EMAIL` で1つだけ登録します。

## ChatGPTの契約でGPTを使う(任意)

OpenAIの[公開ソースのアプリ向けの仕組み](https://developers.openai.com/siwc/token-sharing-open-source.md)を使います。APIキーは要りません。使った分は、自分のChatGPTの契約の上限に数えられます。

```
node tools/chatgpt.mjs login            # このPCで試す。OpenAIの画面で、自分で許可する
node tools/chatgpt.mjs models
node tools/chatgpt.mjs login --server   # 自分のサーバー用に、もう1つつなぐ
node tools/chatgpt.mjs send             # 券を自分のD1へ渡す
```

止めるときは、ChatGPTの設定からKuraの接続を外します。

## 気をつけること

- 会話、文章、キーは、自分のCloudflareのD1に入ります。このリポジトリには入りません
- 頼みごとと、選ばれた自分の言葉は、つないだAIの会社に送られます。無料のGeminiに送った内容は、Googleの改善に使われることがあります
- 1人用です。ほかの人に使わせる作りにはなっていません
- 会社の公式の製品ではありません。OpenAI、Google、Cloudflareとは関係ありません

## 確認

`npm test` で単体テストが動きます。

## ライセンス

[MIT](LICENSE)。同梱の [PDF.js](https://github.com/mozilla/pdf.js) は Apache License 2.0([全文](public/vendor/LICENSE))、[QuickJS](https://bellard.org/quickjs/) の `src/quickjs.wasm` は [quickjs-emscripten](https://github.com/justjake/quickjs-emscripten) のもので MIT([全文](src/quickjs.LICENSE))です。
