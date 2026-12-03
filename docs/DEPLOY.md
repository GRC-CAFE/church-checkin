# 部署指南（教會 Windows 電腦）

> 目標：教會部 Windows 電腦開機後自動跑起點名系統，會眾用手機流動數據掃 QR 就入到。
> 全程 **$0**：唔需要 domain、唔需要 public IP、唔需要開 port。

---

## 0. 概覽

```
會眾手機（流動數據）
      │  HTTPS
      ▼
Tailscale Funnel（只公開 /c/*）
      │
      ▼
教會電腦  node server.js  ──►  SQLite（本機）
      ▲
      │  tailnet only
管理員手機／筆電  ──►  /admin/*
```

- 公開：`https://<主機名>.<tailnet>.ts.net/c/<code>`
- 管理：`https://<主機名>.<tailnet>.ts.net/admin`（只限已登入 tailnet 嘅裝置）

---

## 1. 安裝 Node.js

1. 去 https://nodejs.org 下載 **Node.js 24 LTS**（Windows Installer .msi）
2. 安裝時保持預設選項（會加 `node` 到 PATH）
3. 開「命令提示字元」，確認：

```bat
node --version
```

應該顯示 `v24.x.x`。

---

## 2. 放專案落機

假設放喺 `C:\church-checkin`：

```bat
cd C:\
git clone https://github.com/fatkin1012/church-checkin.git
```

（或者由 GitHub 下載 ZIP 解壓到 `C:\church-checkin`。）

---

## 3. 首次啟動

**先設定管理員密碼**（只喺第一次啟動有效）：

```bat
cd C:\church-checkin
set ADMIN_PASSWORD=你嘅強密碼
set NODE_ENV=production
node server.js
```

- 首次啟動會建立 `data\church.db` 同管理員帳號
- 如果冇設 `ADMIN_PASSWORD`，系統會隨機產生密碼並印喺畫面／`logs\server.log`，**只顯示一次**

另一個視窗測試：

```bat
curl http://localhost:3000/health
```

應該見到 `{"ok":true,"db":"ok",...}`。

---

## 4. 安裝 Tailscale

1. https://tailscale.com/download/windows 下載安裝
2. 用一個免費 **Personal** 帳號登入（3 users 夠 2–3 個 admin）
3. 記低電腦嘅 tailnet 名稱：

```bat
tailscale status
```

見到 `https://<機名>.<tailnet>.ts.net` 就啱。

> ⚠️ Tailscale 免費版係「personal use」。教會屬非商業用途，一般可用；如擔心，可升級付費版。

---

## 5. 設定 Serve / Funnel

**只將 `/c` 公開，其餘（包括 `/admin`）留喺 tailnet：**

```bat
tailscale serve --bg http://127.0.0.1:3000
tailscale funnel --bg --set-path /c http://127.0.0.1:3000
```

檢查：

```bat
tailscale serve status
```

應該見到：
- `https://<機名>.<tailnet>.ts.net` → 私人（tailnet）
- `https://<機名>.<tailnet>.ts.net/c` → Funnel（公開）

> 如果 `funnel` 話未啟用，先去 https://login.tailscale.com/admin/dns 開啟 **Funnel**，並確認已啟用 HTTPS certificates。

**驗證：**
- 用一部**唔喺 tailnet** 嘅手機（流動數據）開 `https://<機名>.<tailnet>.ts.net/c/xxxxxx` → 應該入到（或見到「QR 無效」）
- 開 `https://<機名>.<tailnet>.ts.net/admin` → 應該連唔到（除非部機已登入 tailnet）

---

## 6. 開機自動啟動

用 **Task Scheduler**（工作排程器）：

1. 開「工作排程器」→「建立工作」（唔好用「建立基本工作」）
2. **一般**：
   - 名稱：`church-checkin`
   - 選「不論使用者是否登入都執行」
   - 勾「以最高權限執行」
3. **觸發程序**：新增 →「啟動時」
4. **動作**：新增 →「啟動程式」
   - 程式：`C:\church-checkin\start.bat`
   - 開始於：`C:\church-checkin`
5. **設定**：勾「如果工作失敗，重新啟動間隔 1 分鐘，最多 3 次」
6. 儲存（需要輸入 Windows 密碼）

測試：重啟電腦，等 1 分鐘，開 `http://localhost:3000/health` 應該有回應。

---

## 7. 電源設定（好重要）

控制台 → 電源選項 → 變更計劃設定：

- 「讓電腦睡眠」：**永不**（插電時）
- 「關閉顯示器」：隨意
- 關閉「快速啟動」（控制台 → 電源選項 → 選擇按下電源按鈕的行為）

如果部機會被關機，**聚會前 15 分鐘要開機**，等 Task Scheduler 自動起服務。

---

## 8. 每次聚會流程

1. 開機（或確認已開機）
2. 等約 60 秒
3. 開 `https://<機名>.<tailnet>.ts.net/health` 確認 `"ok":true`
4. 去 `/admin` → 聚會 → 建立場次 → **開放點名**
5. 投影或貼出 QR code
6. 聚會完 → **結束點名**

---

## 9. 備份與還原

- 系統每日自動備份到 `backups\church-YYYYMMDD.db`，保留 30 日
- 手動下載：`/admin` →「下載資料庫備份」
- **還原**：停止服務 → 用備份檔覆蓋 `data\church.db` → 重新啟動

建議每月一次將 `backups\` 複製去 USB 手指。

---

## 10. 疑難排解

| 症狀 | 檢查 |
|---|---|
| `localhost:3000` 連唔到 | `logs\server.log` 有冇錯誤；port 有冇被佔用（`netstat -ano | findstr :3000`） |
| 手機掃 QR 連唔到 | `tailscale funnel status`；Tailscale 有冇連線；Windows 防火牆有冇阻 node |
| `/admin` 由外部開到 | 你設定錯咗，`funnel` 唔應該包 `/admin`；即刻改返 `--set-path /c` |
| QR code 顯示 `http://` 而非 `https://` | 確認經 Tailscale Funnel 進入（有 `X-Forwarded-Proto: https`） |
| 第一次登入唔知密碼 | 睇 `logs\server.log` 入面「首次啟動：已建立管理員帳號」 |

---

## 11. 安全須知

- `NODE_ENV=production` 時 cookie 會加 `Secure`（一定要經 HTTPS 入）
- 管理頁只限 tailnet，唔會經 Funnel 曝光
- 公開頁冇 session code 就見唔到任何名單
- 驗證有 rate limit（每 IP 每 10 分鐘 20 次；同一會員 5 次失敗鎖 15 分鐘）
- 唔好將 `data\`、`backups\`、`logs\` 上傳到任何雲端
