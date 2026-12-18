# Contoso Coffee / Fabric App Lab

## デモの構成

認証済みユーザー向けのデモです。実サービスの処理経路と成否を
「いま、何が使われた？」に表示します。固定応答の疑似AIやダミー分析値は使いません。

| 操作 | 実際に使用するサービス |
| --- | --- |
| 業務依頼の追加・編集 | Form → Function `saveRequest` → Rayfin Database `Item` |
| 業務依頼の削除・再読込 | Rayfin Database（本人の行に限定） |
| 画像・PDF・テキストなどの保存／取得／削除 | Storage `Attachment` → OneLake（本人のファイルに限定、最大10MB） |
| 年別・月別の受注分析 | Connector `coffee` → `LH_ContosoCoffee` SQL analytics endpoint |
| AIチャットからの登録 | Function `chat` → 既存Foundryモデル → 提案 → ユーザー確認 → `saveRequest` |
| AIチャットからの分析表示 | Foundry `show_sales`ツール → コネクタ → 実データ表示 |
| 音声入力 | Microphone → PCM WAV → Function `transcribe` → Azure AI Speech → 編集可能な文字入力 |

フォームはDBへの保存が完了してからクリアします。APIの失敗は画面に表示します。
一覧は依頼の最新50件・ファイルの最初の50件を表示し、それ以上ある場合は明記します。
チャット履歴は画面内のみで、リロードすると消えます。依頼・ファイルはFabricに永続化します。
ファイルの内容のAI検索・OCR・RAGは実装対象外です。

### 分析データ

リポジトリの `Notebook_1.Notebook/notebook-content.py` を
`LH_ContosoCoffee` を既定Lakehouseとして実行し、Filesの注文CSVを
`contoso_monthly_sales` Deltaテーブルへ集計します。その後SQL analyticsの
メタデータを同期します。Notebook実行には利用可能なSparkプールが必要です。

分析金額は `total_incl_tax` の合計です。税込・送料込みで、返品・取消を含む
全注文の金額であり、返品控除後の純売上とは異なります。
データは [Contoso Coffee dummy data](https://static.zenn.studio/permanent/contest/microsoft-fabric-2026/contoso-coffee-dummy-data.zip)
（CC BY 4.0）の架空データです。出典のREADME・LICENSEはLakehouseのFilesに保持します。
LakehouseはPK/FKメタデータを公開していないため、コネクタはkeyless・read-onlyです。
SDK 2.1.0のデコレーター型は`null`を許可しないため宣言ではoptionalを使用し、
受信境界ではNULL／欠落を検証して数値を補完しません。

### AI・音声の前提

**Foundry IQやAzure AI Searchは必須ではありません。**
既存Foundryのツール呼び出し対応モデル `iida-gpt-6-luna` をResponses APIで使用します。
モデルのtool callingをアプリが実行する構成です。GitHub Copilotや
Foundry Agent Serviceの永続エージェントを組み込んだものではありません。
Fabricとは別テナントのため、APIキーをFabricシークレットで管理します。
モデルの利用にはAzure側の課金・クォータ・ネットワーク制約が適用されます。

音声の実動作には **Azure AI Speechリソースが別途必要**です。
マイク権限のあるHTTPS上のEdge／Chromeを想定しています。
最大25秒で録音を止め、16kHz・16bit・モノラルWAVに変換して送信します。
AudioWorkletでPCMを直接取得します。ブラウザーによっては録音できるWebM／MP4を
`decodeAudioData`で読み直せないため、圧縮形式への録音・再デコードは行いません。
認識結果を編集してからチャットを送信でき、音声だけで無確認のDB保存はしません。
アプリ内にSpeechのキー・リソーストークンを公開しません。

アプリルートの対話式ターミナルで次を実行し、マスク入力欄に設定してください。
キーをチャット・ソース・コマンド引数に貼らないでください。

```powershell
npx.cmd rayfin secret set FOUNDRY_API_KEY
npx.cmd rayfin secret set SPEECH_KEY
npx.cmd rayfin secret set SPEECH_ENDPOINT
```

`SPEECH_ENDPOINT` はSpeechのカスタムサブドメインのルートURL
（`https://<resource>.cognitiveservices.azure.com/`）、またはリージョン別のルートURL
（例：`https://japaneast.stt.speech.microsoft.com/`）です。
キーは同じリソースのものを使用し、リージョン別URLではリソースのリージョンを一致させます。
プロジェクトURLやAPIパス、クエリ文字列は指定しません。
未設定時は失敗理由を明示し、ブラウザー音声認識へ無断で切り替えません。
キー設定後に必ずデプロイ済みアプリで実呼び出しを確認してください。

### デモ手順

1. Microsoftでサインインし、フォームから依頼を登録。リロード後に編集して保存。
2. デモ用PDF／画像／テキストをアップロード。リロード後にダウンロードして内容を確認。
3. 2024〜2026年を選択して受注分析を表示し、集計行と金額を確認。
4. チャットに「店舗の販促ポスター作成を依頼として登録」と入力し、提案を確認して保存。
5. チャットに「2025年の受注分析を表示」と入力し、コネクタ実行結果を確認。
6. Speech設定後、「音声入力」→話す→停止→認識結果を編集→送信。
7. テスト用依頼・ファイルは、確認ボタン付きの削除操作で後片付け。

### デプロイ済み環境での確認結果（2026-12-17）

[公開アプリ](https://solar-bloom-4edfdc9f88-japaneast.webapp.fabricapps.net) は
Microsoftサインイン必須です。Database・Storage・Connector・Functions・
静的ホスティングの適用と、`coffee` の生成成功を確認しています。

- フォームの登録 → リロード → 編集 → リロード → 削除 → リロードを確認。
- テキストのアップロード → リロード → 取得BlobのUTF-8内容一致（52バイト）
  → 削除 → リロードを確認。自動ブラウザーのdownloadイベントは取得できないため、
  ローカルへのファイル保存までは検証していません。
- 実Foundry呼び出しによる登録提案、確認後のDB保存、`show_sales` による分析表示を確認。
- 画面のKPIとコネクタが返した集計行の合計が一致。

| 年 | 集計行数 | 受注金額（円） | 注文数 |
| --- | ---: | ---: | ---: |
| 2024 | 31 | 393,891,676 | 154,845 |
| 2025 | 36 | 482,933,802 | 178,958 |
| 2026 | 30 | 445,295,235 | 160,120 |

型チェック・ビルド・lint・78件のテストが成功。幅1440pxと390pxで横のはみ出しがなく、
再読込時のアプリのconsole/renderエラーは0件でした。
この時点ではSpeechリソースは準備待ちでした。

### 音声入力の追加確認（2026-12-18）

- `Unable to decode audio data` を実ブラウザーで再現し、AudioWorkletによるPCM直接取得へ修正。
- 登録済みの `https://japaneast.stt.speech.microsoft.com` を公式のリージョン別API経路で使用。
- 修正版を既存アプリへデプロイ。型・ビルド・lint、フロント76件とFunctions5件のテストが成功。
- ユーザーの実マイクで文字化 → 送信 → Foundry → Lakehouse分析表示まで成功。
  共有画面でも「成功 / 音声認識」と2025年・36行・受注金額482,933,802円を確認。

## この環境での準備

この雛形は Node.js 24 と Rayfin CLI 2.1.0 で動作確認しています。
このPCでは、PowerShellで次を実行すると既存の Node.js を変更せずに
Node.js 24 と Windows の証明書ストアを利用できます。

```powershell
$env:PATH = "$env:LOCALAPPDATA\FabricDevTools\node-v24.24.0-win-x64;$env:PATH"
$env:NODE_USE_SYSTEM_CA = "1"
node --version
npm run build
```

Functions開発にはAzure Functions Core Tools v4も必要です。
このPCではユーザー専用の `FabricDevTools\functions-core-tools` に導入しています。

```powershell
$env:PATH = "$env:LOCALAPPDATA\FabricDevTools\functions-core-tools;$env:PATH"
func --version
```

`npm run dev` は Fabric 上にバックエンドを作成または更新するため、
サインインとワークスペースの確認が必要で、容量を消費する場合があります。
アプリのソースと Lakehouse のデータは別々に管理します。

> **⚠️ This repository is under active development.** Features and instructions may change.

This is the workspace template the Rayfin Copilot plugin uses to build Fabric Apps.
The base is small on purpose: dynamic authentication, theming, an error boundary, and a welcome page that works inside or outside the Fabric portal after sign-in.
Capabilities such as Power BI analytics and trusted server-side functions are added on demand with `npm run pack:add -- <pack>`.

## Workspace layout

The application is an npm workspace with one control root and three base packages:

```text
.
├── package.json                 # Root commands, workspace members, and applied packs
├── rayfin/
│   └── rayfin.yml               # Rayfin services and package paths
├── packages/
│   ├── frontend/                # React, Vite, UI, and static output
│   ├── data/                    # Entity registration and data schema exports
│   ├── shared/                  # Isomorphic contracts shared across runtimes
│   ├── functions/               # Server-side CRUD, Foundry, and Speech calls
│   └── storage/                 # Attachment folder and access policy
└── scripts/                     # Capability-pack tooling and template checks
```

The packages have stable internal names: `@rayfin-app/frontend`, `@rayfin-app/data`, and `@rayfin-app/shared`.
Scaffolding personalizes only the root package name; it does not rename member packages, local dependency keys, or import specifiers.
The root coordinates the workspace but is not another application package.

The base template does not include `packages/functions` or `packages/storage`.
Both capabilities have been applied in this demo.

## Root and package commands

Run the normal workflow from the workspace root:

| Command                      | What it does                                                          |
| ---------------------------- | --------------------------------------------------------------------- |
| `npm run dev`                | Provisions or updates the Fabric backend and starts the frontend.     |
| `npm run dev:frontend`       | Starts only the frontend development server.                          |
| `npm run build`              | Builds shared contracts, Functions, Storage, data, and frontend in order. |
| `npm run build:fabric`       | Builds the workspace with the frontend's Fabric packaging behavior.   |
| `npm run typecheck`          | Type-checks the referenced workspace projects.                        |
| `npm run lint`               | Lints the frontend package.                                           |
| `npm test`                   | Runs frontend and Functions tests (build Functions first).            |
| `npm run preview`            | Previews the built frontend.                                          |
| `npm run pack:add -- <pack>` | Applies a capability pack and installs its dependencies.              |
| `npm run rayfin:up`          | Provisions or updates the app's Fabric resources.                     |
| `npm run test:template`      | Runs template and capability-pack contract tests.                     |

Root commands are the supported day-to-day interface and are also used by plugin validation.
For focused work, npm workspace commands remain available:

```sh
npm run -w @rayfin-app/frontend test
npm run -w @rayfin-app/data build
npm run -w @rayfin-app/shared build
```

Rayfin service commands run from each configured service path, so service build commands are package-local:

- Data uses `packages/data` and runs `npm run build` there.
- Static hosting uses `packages/frontend`, runs `npm run build:fabric` there, and packages `packages/frontend/dist`.
- このデモではFunctionsが有効で、`packages/functions` を使用します。

## The starting view

`packages/frontend/src/App.tsx` implements the authenticated Contoso Coffee demo.
The introduction and live source activity ship in every scaffold.
The optional Finley mascot is off by default.
Default scaffolds contain no companion code, styles, or tests.
Replace `<EmptyStatePreview />` in `App.tsx` with your own view when you start building.
The welcome page is app content and requires an authenticated session.
The app follows the operating-system theme by default, while explicit host appearance and user theme choices take precedence.

Hosted assets are protected by default and standalone sign-in is enabled in `rayfin/rayfin.yml`.
The dynamic auth service lets the SDK establish the current embedded identity before restoring a standalone session or falling back to Rayfin CLI sign-in during local development.
When automatic authentication is unavailable, the gate offers Microsoft sign-in from a user gesture instead of rejecting an outside-portal browser.
Configuration or authentication failures never expose the welcome or other app content.
Features use `await getRayfinClient()` for authorized service operations; keep the root authentication boundary intact.

During `npm run dev:frontend`, the first source change moves the page from the introduction to a live building view.
It reflects the source you add and edit across the workspace: screens and styling in `packages/frontend`, shared logic in `packages/shared`, owned records in `packages/data`, and connections in `rayfin/`.
Authored frontend service modules contribute to **Calculations**; the stock authentication service stays excluded.
It reports observed edits only, never build progress or a claim that the app is finished.
A missed poll keeps the last observed state rather than returning to the introduction.
A production build ships no dev endpoint, so the page stays on the introduction.
The development-only feed is provided by `@microsoft/rayfin-local-dev` and never reaches the production bundle.

### Replacing the welcome

Replace the `EmptyStatePreview` import and render in `packages/frontend/src/App.tsx` with your app.
If removing the welcome files, first remove `sourceActivity: true` from the `rayfinLocalDev` options in `packages/frontend/vite.config.ts`.
Update `App.spec.tsx` and `Root.spec.tsx` for the new view, removing their `Welcome.activity` mocks and welcome-specific assertions while preserving auth-gate coverage.
Then remove `EmptyStatePreview.tsx`, `Welcome*`, and `FabricAppMark.tsx`.
If the optional companion was included, remove `Finley.tsx`, `Finley.css`, and `Finley.spec.tsx` too.
Run typecheck, build, and tests after cleanup so no dangling imports remain.

## Capability packs

Apply a capability before customizing the app:

```sh
npm run pack:add -- analytics
npm run pack:add -- functions
npm run pack:add -- storage
```

Storage is still rolling out and is not enabled in every Fabric environment yet.
Confirm that the target environment supports storage before building file uploads or attachments.

Packs install dependencies with one root npm workspace install.
They do not create nested lockfiles or a separate nested installation.

The functions pack creates `packages/functions` as `@rayfin-app/functions`, enables the service at that path, and wires its generated schema into the frontend client.
It composes the functions build into the root build, Fabric build, and type-check commands.
Reapplying the pack preserves authored files.

The storage pack enables storage and the data service it requires, adds a `packages/storage` workspace with an owner-scoped starter folder, and composes typed storage onto the frontend client.
Keep `packages/frontend/src/lib/storage-schema.ts` aligned with the folders registered in `packages/storage/rayfin/storage/schema.ts`.

If an install fails, the runner rolls back pack-owned file changes and reports any concurrent edits it cannot safely restore.
It preserves the install error and leaves the pack retryable.
Installed dependencies and installer-written lockfiles are not rolled back.
Follow the [failure recovery guidance](scripts/pack-manifest.md#failure-recovery) before continuing.

Template tests validate the pack structure and wiring.
With app dependencies installed, they also check the starter and analytics seed against the generated frontend lint rules.
They do not validate deployed secrets, app-identity permissions, downstream endpoints, or the maximum duration supported by the hosted functions path.

## Distribution and repository validation

The CLI and VS Code display this workspace as **✨ Use default template**, using the existing `blankapp` template ID.
Its canonical `universal-app` name remains hidden to avoid a duplicate listing, but it stays selectable explicitly for plugin automation.

Inside the Rayfin repository, the parent `samples/universal-app/` directory is a contributor-only Rush validation harness.
The harness generates an ephemeral `target/`, replaces published Rayfin ranges only in that target with repository-local package links, installs it, and runs the root validation commands.
The outer harness, local links, generated target, and target install output are not part of a generated app.
The committed inner template keeps published Rayfin ranges and uses `*` for local workspace members, so it remains distributable without repository-relative dependencies.

## Prerequisites

Install a [supported Node.js release](https://nodejs.org/en/download): Node.js 20, 22, or 24.
Docker Desktop or Docker Engine is required only when using the Docker development provider.
Rayfin handles Fabric sign-in when needed.
Protected sites sign in automatically when hosted, while public sites show a Microsoft sign-in screen.
Local development auto-signs in for both site types (`autoLogin: true` is set in `vite.config.ts`) using the Rayfin CLI session.
Run `npx rayfin login` before starting the app if you need to sign in or switch accounts.
GitHub Copilot CLI is not required to scaffold or run this app.

## Instructions for building a new web app

1. **Open the generated app**: Open a terminal in the project created by the Rayfin CLI, VS Code, or the Rayfin Copilot plugin.
2. **Install dependencies if needed**: Run `npm install` from the workspace root.
3. **Build the app**: Use your preferred editor or coding agent.
   If you use GitHub Copilot CLI, run `copilot`, then describe what you want to build.
   If the app should read an existing Power BI semantic model, include its name or dataset ID.
   If it should own its own records, or you want a mock-up, say so instead.
4. **Deploy it**: Ask Copilot to deploy, or run `npm run rayfin:up`, then open the Fabric URL it returns.
   Both the direct static-hosting URL and the Fabric portal URL support authenticated use.
   App content remains protected until sign-in succeeds.

## Seeing your changes

The recommended loop runs both Rayfin services and the frontend:

```sh
npm run dev
```

To run only Vite while working on frontend code:

```sh
npm run dev:frontend
```

To update the deployed app:

```sh
npm run rayfin:up
```

Open the direct hosting URL to use the app standalone, or the [Fabric portal](https://app.fabric.microsoft.com) to see it inside the Fabric shell.

<details>
<summary><strong>💡 Tips</strong></summary>

- Use **Shift + Tab** in Copilot to switch to **Plan mode**, where Copilot will present a plan and ask for confirmation before writing any code.

</details>

<details>
<summary><strong>📝 Example prompts</strong></summary>

- `Create a sales performance dashboard using the "Contoso Sales" semantic model. Include revenue KPIs, a monthly trend line chart, top 10 stores by profit, and a regional breakdown bar chart.`
- `Build an executive summary app for the "HR Analytics" model with headcount by department, attrition rate trends over the past 3 years, and a data grid of open positions sorted by days-to-fill.`
- `I want a customer insights app using dataset ID 4053a155-34a9-4b74-9bc2-e162f1b27fc7. Show customer lifetime value distribution, churn risk segmentation, and a filterable table of top accounts.`
- `Create a supply chain monitoring dashboard from the "Logistics Ops" model. I need inventory levels by warehouse, on-time delivery rate KPIs, and a heatmap of shipping delays by region and month.`
- `Build a financial reporting app using the "GL Financials" semantic model with a P&L summary, expense breakdown by cost center, and quarter-over-quarter variance charts. Add a date range filter across all visuals.`
- `Build an app where my team can log onboarding tasks and tick them off, where each person only sees their own.`
- `Build me a mock-up dashboard of support ticket volume — I don't have a data source yet, use sample data.`
- `Build a workflow that submits approved requests to our third-party fulfillment API without exposing its API key.`
- `Build an app that asks our published Fabric data agent a question and shows the answer.`
- `Build an expense tracker where each receipt can include an uploaded image.`

</details>

## Need help?

If you have any questions or run into any problems, please [file a Rayfin issue](https://github.com/microsoft/project-rayfin/issues/new/choose).
