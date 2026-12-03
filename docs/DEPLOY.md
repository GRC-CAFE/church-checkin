# 部署指南（教會 Windows 電腦）

> 目標：教會部 Windows 電腦開機後自動跑起點名系統，會眾用手機流動數據掃 QR 就入到。
> 全程 **$0**：唔需要 domain、唔需要 public IP、唔需要開 port。

---

## 0. 架構（兩個 port，網絡層隔離）

```
會眾手機（流動數據）
      │ HTTPS :443
      ▼
Tailscale Funnel  ──►  127.0.0.1:3001（公開版 app，只有 /c/*）
                              │
                              ▼
                        SQLite（本機）
                              ▲
管理員（已登入 tailnet）        │
      │ HTTPS :8443           │
      ▼                      │
Tailscale Serve   ──►  127.0.0.1:3000（完整 app，含 /admin）
```

| 用途 | 網址 | 邊個入到 |
|---|---|---|
| 會眾點名 | `https://<機名>.<tailnet>.ts.net/c/<code>` | 全世界（要有效 code） |
| 管理後台 | `https://<機名>.<tailnet>.ts.net:8443/admin` | 只限 tailnet 裝置 |
| 健康檢查 | `https://<機名>.<tailnet>.ts.net:8443/health` | 只限 tailnet 裝置 |

> 公開版係**獨立 process**，根本冇 admin route；即使 Funnel 設定出錯，`/admin` 都只會 404。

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
set ADMIN_PASSWORD=你的密碼
set NODE_ENV=production
node server.js
```

- 首次啟動會建立 `data\church.db` 同管理員帳號
- 如果冇設 `ADMIN_PASSWORD`，系統會隨機產生密碼並印喺畫面／`logs\server.log`，**只顯示一次**
- 應該見到兩行：
  ```
  church-checkin (admin + public) http://localhost:3000
  church-checkin (public only) http://localhost:3001
  ```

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

> ⚠️ Tailscale 免費版係「personal use」。教會屬非商業用途，一般可用；如担心，可升級付費版。

---

## 5. 設定 Serve / Funnel

**第一次要先啟用 Serve/Funnel**：執行下面指令時如果叫你開網址，去 `https://login.tailscale.com/f/serve?node=...` 撳 **Enable**（同時 Enable HTTPS certificates）。

```bat
tailscale funnel --bg --yes --https 443 3001
tailscale serve  --bg --yes --https 8443 3000
```

檢查：

```bat
tailscale serve status
```

應該見到：

```
https://<機名>.<tailnet>.ts.net (Funnel on)
|-- / proxy http://127.0.0.1:3001

https://<機名>.<tailnet>.ts.net:8443 (tailnet only)
|-- / proxy http://127.0.0.1:3000
```

**驗證（重要）：**

| 測試 | 預期 |
|---|---|
| 用**唔喺 tailnet** 嘅手機開 `https://<機名>.<tailnet>.ts.net/admin` | **404** |
| 用**唔喺 tailnet** 嘅手機開 `https://<機名>.<tailnet>.ts.net/health` | **404** |
| 喺已登入 tailnet 嘅裝置開 `https://<機名>.<tailnet>.ts.net:8443/admin` | 登入頁 |
| 用唔喺 tailnet 嘅手機開 `https://<機名>.<tailnet>.ts.net/c/xxxxxx` | 點名頁或「QR 無效」 |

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

> `ADMIN_PASSWORD` 只需要第一次設定。之後帳號已存在，唔會再用到呢個環境變數。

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
3. 開 `https://<機名>.<tailnet>.ts.net:8443/health` 確認 `"ok":true`
4. 去 `https://<機名>.<tailnet>.ts.net:8443/admin` → 聚會 → 建立場次 → **開放點名**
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
| 公開網址 `/admin` 唔係 404 | 你設定錯咗 port（funnel 必須指 3001，serve 指 3000） |
| QR code 顯示 `http://` 而非 `https://` | 確認經 Tailscale Funnel 進入（會帶 `X-Forwarded-Proto: https`） |
| 第一次登入唔知密碼 | 睇 `logs\server.log` 入面「首次啟動：已建立管理員帳號」 |

---

## 11. 安全須知

- 公開版（3001）係獨立 process，**冇 admin route**；`/admin`、`/health` 一律 404
- 管理頁只經 `:8443` Serve，限定 tailnet
- `NODE_ENV=production` 時 cookie 加 `Secure`（一定要經 HTTPS）
- 公開頁冇 session code 就見唔到任何名單
- 驗證有 rate limit（每 IP 每 10 分鐘 20 次；同一會員 5 次失敗鎖 15 分鐘）
- 唔好將 `data\`、`backups\`、`logs\` 上傳到任何雲端
