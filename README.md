# 北方訊號｜朝鮮 IPTV 播放器

![北方訊號訊號星徽](renderer/assets/northsignal-logo.svg)

「北方訊號」是一款播放朝鮮IPTV的播放器，提供朝鮮中央電視台、龍南山電視台、萬壽山電視台與體育電視台的 HLS 直播接收、頻道切換、PNG 截圖和 WebM 錄影。播放器採多視圖工作區，將即時收看、擷取檔案與偏好設定分開呈現；截圖和錄影的儲存位置可在介面內管理。

介面以黑色搪瓷、黃銅刻度與訊號紅為主。訊號星徽以同一份透明 SVG 用於側欄、整合式標題列與待機畫面，維持產品識別一致。

> **目前版本：** `0.4.3`　|　**發行版本：** Windows x64 portable、macOS Intel／Apple Silicon　|　**GitHub：** [popuchoco/chosun-iptv-player](https://github.com/popuchoco/chosun-iptv-player)

## 目錄

- [功能](#功能)
- [預設頻道與來源](#預設頻道與來源)
- [快捷鍵](#快捷鍵)
- [開發環境](#開發環境)
- [建置 Windows 與 macOS 版本](#建置-windows-與-macos-版本)
- [自動發行](#自動發行)
- [儲存位置與設定](#儲存位置與設定)
- [播放與擷取原理](#播放與擷取原理)
- [安全性設計](#安全性設計)
- [專案結構](#專案結構)
- [驗證與測試](#驗證與測試)
- [已知限制與疑難排解](#已知限制與疑難排解)
- [設計與授權](#設計與授權)

## 功能

- **四個預設頻道**：朝鮮中央電視台、龍南山電視台、萬壽山電視台、體育電視台；可從頻道卡或上一台／下一台控制切換。
- **HLS 播放與來源選擇**：每台可用來源列於訊號面板；可手動切換來源，也可啟用自動備援切換。
- **PNG 截圖**：擷取目前播放器畫格，一鍵存入指定資料夾。
- **WebM 錄影**：錄製播放器媒體畫面；資料分段寫入磁碟，避免長時間錄影將完整影片留在記憶體中。
- **擷取檔案庫**：搜尋、篩選截圖與錄影，並以系統預設程式開啟檔案或在檔案總管中顯示位置。
- **本機偏好設定**：管理截圖／錄影資料夾、切換自動備援、記住上次選取頻道。
- **桌面視窗控制**：無原生標題列的介面整合拖曳、最小化、最大化／還原與關閉；系統偏好設定位於左下角齒輪。

## 預設頻道與來源

來源清單集中於 [`src/shared/channels.json`](src/shared/channels.json)，同一份資料提供介面頻道卡與主程序串流代理的允許清單。

| 頻道 | 播放來源 |
| --- | --- |
| 朝鮮中央電視台（KCTV） | `https://stream.intchoson.com/kctv/index.m3u8`、`https://stream.intchoson.com/kctv/main_stream.m3u8`、`https://live.koryocdn.org/kctv/index.m3u8`、`https://tv.intchoson.com/kctv/main_stream.m3u8` |
| 龍南山電視台 | `https://live.koryocdn.org/ryongnamsan/index.m3u8` |
| 萬壽山電視台 | `https://live.koryocdn.org/mansudae/index.m3u8` |
| 體育電視台 | `https://live.koryocdn.org/sports/index.m3u8` |

KCTV 第四個來源取自 iptv-org 紀錄；其主機與前三個來源不同。頻道資料標示的畫質是介面提示，不保證來源端目前實際輸出規格或可用性。

### 來源參考

- [iptv-org：KCTV issue #28116](https://github.com/iptv-org/iptv/issues/28116)
- [iptv-org：龍南山電視台頻道資料](https://iptv-org.github.io/channels/kp/RyongnamsanTelevision)
- [iptv-org：萬壽山電視台 issue #59417](https://github.com/iptv-org/iptv/issues/59417)
- [iptv-org：體育電視台頻道資料](https://iptv-org.github.io/channels/kp/SportsTelevision)

## 快捷鍵

快捷鍵只在「即時收看」畫面生效；焦點位於輸入欄位時不攔截按鍵。

| 按鍵 | 動作 |
| --- | --- |
| `Space` | 播放／暫停 |
| `S` | 截圖 |
| `R` | 開始／停止錄影 |

## 開發環境

開發環境需安裝 Node.js 22 與 npm。GitHub Actions 會在標記版本時測試並建置 Windows x64，以及 macOS Intel 和 Apple Silicon 版本。

```powershell
git clone https://github.com/popuchoco/chosun-iptv-player.git
cd chosun-iptv-player
npm ci
npm run check
npm test
npm start
```

`npm start` 會先將本機相依的 hls.js 複製到 `renderer/vendor/`，再啟動 Electron。播放直播需要網路；介面與 HLS 播放程式本身不會從遠端載入執行碼。

## 建置 Windows 與 macOS 版本

### 免安裝版

```powershell
npm run build:portable
```

產物位於 `release/North-Signal-0.4.3-x64-portable.exe`。Electron runtime、介面、hls.js 與 production dependencies 會一併封裝，使用者執行 portable 版本不需要另外安裝 Node.js。

### macOS DMG 與 ZIP

在 macOS 開發主機執行：

```sh
npm run build:mac -- --x64    # Intel
npm run build:mac -- --arm64  # Apple Silicon
```

產物為 `release/North-Signal-0.4.3-{x64|arm64}.{dmg|zip}`。GitHub Actions 分別在 Intel 與 Apple Silicon runner 原生建置。macOS 套件目前未使用 Apple Developer ID 簽署或公證，首次開啟時 macOS 可能要求使用者確認允許開啟。

### 未封裝目錄（開發／檢查用）

```powershell
npm run build:dir
```

未封裝程式輸出至 `release/win-unpacked/`。首次建置需要 npm registry 與 Electron runtime 下載服務可連線。專案未設定程式碼簽章憑證，portable 執行檔不含數位簽章。

## 自動發行

每次發行時先更新 `package.json` 與 lockfile 的版本，並在相同 commit 建立 `vX.Y.Z` 標籤。標籤推送到 GitHub 後，`.github/workflows/release.yml` 會執行檢查與測試、建置三種平台組合，最後建立 GitHub Release、附上平台安裝檔及 `SHA256SUMS.txt`，並產生版本說明。

```sh
npm version 0.4.4 --no-git-tag-version --ignore-scripts
git add package.json package-lock.json
git commit -m "Prepare 0.4.4 release"
git tag -a v0.4.4 -m "North Signal 0.4.4"
git push origin main --follow-tags
```

工作流程會確認標籤版本與 `package.json` 一致；不一致時停止發行。若要手動重跑，前往 GitHub Actions 的 **Build and publish release**，以 `main` 執行並輸入既有標籤（例如 `v0.4.3`）；工作流程會更新該 Release 的套件與說明。建立 Release 使用工作流程專屬的 `GITHUB_TOKEN`，不需要另設個人存取權杖。若要提供 macOS 簽章／公證安裝檔，仍需設定 Apple Developer 憑證與 notarization secrets。

## 儲存位置與設定

首次啟動時，預設儲存目錄為：

- 截圖：`%USERPROFILE%\Pictures\North Signal\Screenshots`
- 錄影：`%USERPROFILE%\Videos\North Signal\Recordings`

可由左下角齒輪進入偏好設定，再用資料夾選擇器更改路徑。應用程式設定保存在 Electron 的使用者資料目錄之 `settings.json`，包含資料夾路徑、自動備援狀態、上次頻道與最近擷取檔案索引。設定採版本化 schema；較舊設定會遷移，無法解析的 JSON 會先保留副本再重建預設值。

頻道來源不是使用者偏好設定；若要新增或修改內建頻道，請更新 `src/shared/channels.json` 並執行驗證與測試。

## 播放與擷取原理

播放器使用本機封裝的 hls.js 解讀 HLS。Electron 主程序透過 `northsignal://app` 自訂 scheme 提供介面資產與同源 HLS 代理。代理會重寫播放清單內的子清單、片段、字幕和金鑰 URI，renderer 因此不需直接跨網域請求串流資源；代理只接受頻道目錄中的 HTTPS 播放入口及該來源允許目錄內的資源。

截圖使用目前播放器影格輸出 PNG。錄影使用 Chromium `MediaRecorder` 擷取播放器媒體串流，分段傳給主程序並直接寫入 `.webm` 檔案；不錄製桌面或其他應用程式畫面。可用編碼器依 Electron／Chromium 執行環境而異。

## 安全性設計

- Renderer 停用 Node integration，啟用 `contextIsolation`、sandbox 與限制式 CSP。
- Preload 只暴露播放器所需的窄介面，不暴露任意 IPC、檔案系統或通用命令執行能力。
- IPC 檢查呼叫來源必須是本機 `northsignal://app`。
- 串流代理只接受目錄列出的 HTTPS HLS 來源，並限制重導向及播放清單中的子資源路徑。
- 擷取檔案使用獨佔檔名建立並限制資料大小；開啟或顯示位置只允許檔案庫登錄的 PNG／WebM，並以實際解析路徑檢查檔案建立時所在資料夾，拒絕 symlink 逃逸。更改儲存目的地不會搬移或清除舊檔案紀錄。

## 專案結構

```text
main.cjs                         Electron 啟動入口
preload.cjs                      版本化 contextBridge API
src/
  main/
    bootstrap.cjs                主程序組裝與生命週期
    create-main-window.cjs       無標題列主視窗
    register-ipc-handlers.cjs    IPC 路由與來源檢查
    app-protocol.cjs             northsignal://app 靜態資產服務
    stream-proxy.cjs             HTTPS HLS 代理與 URI 重寫
    preferences-store.cjs        設定 schema、遷移與原子儲存
    capture-service.cjs          截圖、錄影及檔案庫
  shared/
    channels.json                內建頻道與來源資料
    channel-catalog.cjs          頻道目錄 schema 驗證
renderer/
  app.mjs                        畫面狀態、導航與 IPC 協調
  modules/
    playback-controller.mjs      HLS 播放、來源切換與備援狀態
    recording-controller.mjs     MediaRecorder、寫入佇列與錄影生命週期
    channel-selector.mjs         頻道選擇器
    capture-library.mjs          擷取檔案庫
    formatters.mjs               日期、時間與檔案大小格式
  styles/                        基礎、主題、視窗、可及性與閱讀性樣式
  assets/northsignal-logo.svg    共用訊號星徽
test/                            Node.js 原生測試
docs/ARCHITECTURE.md             架構與設計 QA 紀錄
DESIGN.md                        產品視覺與介面契約
```

## 驗證與測試

```powershell
npm run check
npm run validate:catalog
npm test
```

- `npm run check`：檢查 JavaScript 語法及頻道目錄；目錄至少需包含一組有效頻道。
- `npm run validate:catalog`：單獨驗證頻道 schema 與來源格式。
- `npm test`：使用 Node.js 內建測試工具執行離線測試，涵蓋設定遷移、檔案路徑／symlink 防護、變更資料夾後保留檔案庫、串流代理競態與 session 上限、播放備援、錄影防重入、IPC 信任來源和 HLS URI 重寫；不需連線至 IPTV。

## 已知限制與疑難排解

- **沒有訊號／持續緩衝：** IPTV/CDN 可能暫時中斷、網路無法連到來源或串流格式改變。可在來源面板手動改源、重新連線，或確認自動備援已啟用。播放器不保證第三方來源持續可用。
- **備援來源也無法播放：** 代理只允許已登錄來源與其允許路徑。如果播放清單轉向目錄外的第三方主機或路徑，該資源會被拒絕；新增來源前應檢查內容並更新安全允許清單，不要直接放寬為任意 URL。
- **無法截圖：** 必須先有已解碼的播放畫面；來源不可用時沒有畫格可擷取。檔案會寫入偏好設定中目前指定的資料夾。
- **無法錄影：** 先播放並等待畫面載入；確認可用磁碟空間與錄影資料夾寫入權限。若 Electron／Chromium 環境不支援 `MediaRecorder`，錄影功能將回報不支援。
- **檔案庫找不到檔案：** 檔案庫顯示最近登錄且仍存在的檔案；搬移或刪除檔案後，可重新整理檔案庫或確認檔案位置。

## 授權與第三方通知

本專案原始碼依 **Mozilla Public License 2.0（MPL-2.0）** 授權，完整條文見 [`LICENSE`](LICENSE)。第三方套件各自保留其授權；hls.js 與建置相依套件的版本／授權資訊見 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
