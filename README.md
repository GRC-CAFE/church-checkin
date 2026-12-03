# church-checkin

教會聚會點名系統 — 自架（self-hosted）、零月費、資料留在教會電腦。

會眾用手機掃 QR code → 揀自己個名 → 首次驗證（手機尾 4 位 + 生日）→ 一按完成。
管理員喺後台管理會員、聚會場次、即時出席、報表同備份。

---

## 功能

**會眾**
- 手機掃 QR → 揀名 → 點名，三步內完成
- 首次驗證：手機尾 4 位 + 生日 MMDD（或管理員設定嘅替代碼）
- Cookie 記住裝置 180 日，之後一按即完成
- 一部手機可以為已綁定嘅家庭成員一次過點名
- 繁體中文、大字體、長者友好

**管理**
- 會員管理 + CSV 匯入（先 dry-run 報告）/ 匯出（Excel 相容 BOM）
- 聚會場次（崇拜 / 祈禱會 / 查經班 / 其他）、一次性 6 位 code、QR
- 即時出席名單、人數、缺席名單
- 櫃檯模式（幫冇手機嘅人代點名）
- 個人出席歷史、按月 / 按類型統計、報表 CSV
- 每日自動備份（保留 30 日）、手動下載
- 裝置綁定清單與撤銷
- 審計 log、rate limit、security headers

---

## 畫面

> 以下為示範資料（假名）。

### 會眾（手機）

<p>
  <img src="docs/screenshots/public-checkin.png" width="250" alt="點名名單">
  <img src="docs/screenshots/public-verify.png" width="250" alt="首次驗證">
  <img src="docs/screenshots/public-success.png" width="250" alt="點名成功">
</p>

### 管理後台

<p>
  <img src="docs/screenshots/admin-dashboard.png" width="420" alt="後台首頁">
  <img src="docs/screenshots/admin-session-qr.png" width="420" alt="聚會 QR">
</p>

<p>
  <img src="docs/screenshots/admin-attendance.png" width="420" alt="即時出席">
  <img src="docs/screenshots/admin-stats.png" width="420" alt="統計">
</p>

<p>
  <img src="docs/screenshots/admin-members.png" width="420" alt="會員管理">
  <img src="docs/screenshots/admin-devices.png" width="420" alt="裝置綁定">
</p>

---

## 架構

```
會眾手機（流動數據）
      │ HTTPS :443
      ▼
Tailscale Funnel ──► 127.0.0.1:3001（公開版，只有 /c/*）
                            │
                       SQLite（本機）
                            ▲
管理員（已登入 tailnet）      │
      │ HTTPS :8443         │
      ▼                      │
Tailscale Serve ──► 127.0.0.1:3000（完整版，含 /admin）
```

- 公開版係**獨立 process**，根本冇 admin route
- 唔需要 domain、public IP、port forwarding、月費

---

## 技術

- **Node.js 24**，內建 `node:sqlite`（零原生依賴）
- Server-rendered HTML + 少量 vanilla JS（**無 build step**）
- **零 npm 依賴**
- QR 用 vendored `qrcode-generator`（MIT）

---

## 快速開始（開發）

```bash
git clone https://github.com/fatkin1012/church-checkin.git
cd church-checkin
ADMIN_PASSWORD=your-password NODE_ENV=development node server.js
```

- 健康檢查：http://localhost:3000/health
- 後台：http://localhost:3000/admin

```bash
npm test    # 64 個自動測試
```

---

## 部署（教會 Windows 電腦）

**推薦：用安裝包**

1. 去 [Releases](https://github.com/fatkin1012/church-checkin/releases) 下載 `church-checkin-setup-v*.zip`
2. 解壓到 `C:\church-checkin`
3. 雙擊 `install.bat`，設定管理員密碼
4. 完成後開 `http://localhost:3000/admin`

安裝包已內附 Node.js，唔需要另外安裝。

**手機掃碼**需要 Tailscale（因為會眾用自己嘅流動數據），詳見 [docs/DEPLOY.md](docs/DEPLOY.md)。

---

## 資料與私隱

- 所有會員及出席資料只存喺教會電腦嘅 SQLite，**不會上傳雲端**
- 公開頁面冇有效 session code 就見唔到任何名單
- 管理頁只限 tailnet 裝置，並有密碼 + 審計紀錄
- 驗證有 rate limit（每 IP 每 10 分鐘 20 次；同一會員 5 次失敗鎖 15 分鐘）

---

## 專案結構

```
server.js              入口（同時起 3000 完整版 / 3001 公開版）
src/
  app.js               路由與中介層
  db.js                schema / migration
  auth.js              管理員認證
  device.js            裝置綁定
  verify.js            驗證規則
  csv.js               CSV 匯入/匯出
  backup.js            每日備份
  routes/              admin / public / attendance / stats ...
vendor/qrcode.cjs      QR 產生（MIT, Kazuhiko Arase）
tools/set-admin.mjs    設定管理員密碼
docs/DEPLOY.md         Windows + Tailscale 部署指南
test/                  自動測試
```

---

## Roadmap

- 活動報名（名額、截止、候補）
- 查經班分組、課程進度、每堂點名

---

## 授權

未指定授權（預設保留所有權利）。如要開源發佈，請加入 `LICENSE`。
