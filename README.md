# 北方訊號 — Electron 桌面播放器

多視圖 Electron app：直播畫面、擷取檔案、偏好設定分開呈現，不再是單一長頁。主畫面把頻道切換、HLS 播放與來源備援收在一個監看工作區；截圖資料夾及錄影資料夾由原生資料夾選擇器管理。Windows 版使用無原生標題列視窗：上方整合拖曳區與最小化／最大化／關閉按鈕，偏好設定收在左下角齒輪。

視覺採黑色搪瓷儀表台、黃銅刻度與紅色播出燈；訊號星章、斜切面板與待機畫面的放射印刷紋理，借用工業廣播設備及勞動海報的視覺語彙。

## 在 Windows 執行

需要 Node.js 與 npm。

```powershell
cd "C:\Users\Hsin\Documents\Codex\2026-12-10\new-chat\outputs\kctv-control-room"
npm install
npm run check
npm test
npm start
```

第一次啟動會把 hls.js 複製到 `renderer/vendor`，之後播放器 UI 與 HLS 播放程式都隨 app 本機打包。觀看直播仍需要網路。

## 建置免安裝版

```powershell
npm run build:portable
```

Windows x64 免安裝執行檔會輸出到 `release`。Electron runtime、介面、hls.js 和相依套件一起包入，使用者不必另裝 Node.js。程式偏好設定留在該 Windows 使用者的 Electron user-data 目錄；擷取媒體寫入「偏好設定」指定的截圖／錄影資料夾。首次建置需要網路下載 npm 相依套件與 Electron runtime。

## 內建功能

- 朝鮮中央、龍南山、萬壽山、體育電視台四個預設頻道；頻道卡、上一台／下一台可快速切換。
- KCTV 有三個你提供的來源，另加 GitHub issue 記錄的 `tv.intchoson.com` 路徑作第四備援；支援自動輪替與手動指定來源。
- 一鍵 PNG 截圖、WebM 錄影；錄影資料以分段方式直接寫入磁碟，不需把整段長影片留在記憶體。
- 本機擷取檔案庫可搜尋、篩選，並用系統預設程式開啟或在檔案總管顯示。
- 快捷鍵：`Space` 播放／暫停、`S` 截圖、`R` 開始／停止錄影。
- Electron 主程序提供受限的同源 HLS 代理，會重寫清單中的子清單、字幕、金鑰及片段網址，讓 renderer 不直接跨來源抓取串流。

## 來源與播放限制

- [KCTV issue #28116](https://github.com/iptv-org/iptv/issues/28116)；該紀錄的主串流網域為 `tv.intchoson.com`，與你提供的 `stream.intchoson.com` 不同。
- [龍南山頻道資料](https://iptv-org.github.io/channels/kp/RyongnamsanTelevision)。
- [萬壽山 issue #59417](https://github.com/iptv-org/iptv/issues/59417)。
- [體育電視台頻道資料](https://iptv-org.github.io/channels/kp/SportsTelevision)：韓文名稱「체육텔레비죤」，頻道格式資料列為 1080i／576i；目前播放器串流採用提供的 Koryo CDN HLS 路徑。
- HLS 由 hls.js 播放；受限代理僅接受內建來源清單中的 HTTPS 串流，遠端請求在 Electron 主程序中發出，不依賴串流伺服器提供 CORS 標頭。來源停播、網路不可達、串流格式不相容或清單參照其他未允許主機時，播放器仍會回報錯誤並嘗試下一個備援來源。

## 專案結構

- `main.cjs`：啟動入口；僅將 Electron 依賴注入主程序 bootstrap。
- `src/main/`：視窗、IPC、app protocol、串流代理、偏好設定和檔案擷取服務，各自維持單一責任。
- `src/shared/`：經 schema 驗證的頻道目錄；renderer 和主程序都從同一份資料取用。
- `preload.cjs`：版本化的最小 context-bridge API，不直接暴露 Node 或任意 IPC。
- `renderer/app.mjs`：畫面協調與播放流程；`renderer/modules/` 負責頻道卡、檔案庫與格式化。
- `renderer/index.html`、`renderer/styles/`、`renderer/assets/`：模組化樣式與透明訊號星徽 SVG，供側欄、標題區和待機牌共用。
- `test/`：使用 Node 原生測試工具驗證目錄、設定遷移、擷取、protocol、IPC 邊界及 HLS 代理。
- `DESIGN.md`、`docs/ARCHITECTURE.md`：產品設計契約和模組維護說明。

主程序以 `northsignal://app` 私有安全 protocol 提供本機 app 資產及同源 HLS 代理；代理只轉送明確列出的 HTTPS 播放來源及其同目錄資源，renderer 使用 `contextIsolation`、sandbox、停用 Node integration 與 restrictive CSP。播放器使用遠端串流資料，但不載入遠端程式碼。

## 驗證與發佈

- `npm run check`：檢查主程序、preload、renderer modules、腳本和測試的 JavaScript 語法，並驗證 4 個頻道記錄。
- `npm test`：執行離線單元／整合測試；測試使用暫存目錄，不會連接 IPTV。
- `npm run build:portable`：打包 Windows x64 免安裝版。
- 發佈前請確認版本同步於 `package.json`、介面版號與串流代理 User-Agent；同步更新 `package-lock.json`，並附上測試結果及第三方授權。

## 設計檢查

實作保留 `DESIGN.md` 定義的工業廣播控制台個性，而不是套入通用 dashboard 範本。檢查依 UI/UX Pro Max 的層級與互動模式、TypeUI Fundamentals 的可讀性／鍵盤／焦點準則，以及 Avoid AI Design 的樣板化特徵掃描執行；細項和目前結果記錄在 `docs/ARCHITECTURE.md`。
