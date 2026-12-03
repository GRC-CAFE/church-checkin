# 部署指南（教會 Windows 電腦）

> 目標：教會部 Windows 電腦開機後自動跑起點名系統，會眾用手機流動數據掃 QR 就入到。
> 全程 **$0**：唔需要 domain、唔需要 public IP、唔需要開 port。

---

## 0. 架構（兩個 port，網絡層隔離）

```
會眾手機（流動數據）
      │ HTTPS :443
      ▼
Tailscale Funnel  ──►  127.0.0.1:3001（公開版，只有 /c/*）
                              │
                              ▼
                        SQLite（本機）
                              ▲
管理員（已登入 tailnet）        │
      │ HTTPS :8443           │
      ▼                      │
Tailscale Serve   ──►  127.0.0.1:3000（完整版，含 /admin）
```

| 用途 | 網址 | 邊個入到 |
|---|---|---|
| 會眾點名 | `https://<機名>.<tailnet>.ts.net/c/<code>` | 全世界（要有效 code） |
| 管理後台 | `https://<機名>.<tailnet>.ts.net:8443/admin` | 只限 tailnet 裝置 |
| 健康檢查 | `https://<機名>.<tailnet>.ts.net:8443/health` | 只限 tailnet 裝置 |

> 公開版係**獨立 process**，根本冇 admin route；即使 Funnel 設定出錯，`/admin` 都只會 404。

---

## 1. 前置

- Windows 10 / 11（x64）
- 穩定寬頻
- 一個 Tailscale 帳號（免費 Personal 計劃：3 users、100 devices）
- 教會電腦嘅管理員權限（安裝 Tailscale 用）

---

## 2. 安裝（推薦：安裝包）

### 2.1 下載

去 [Releases](https://github.com/fatkin1012/church-checkin/releases) 下載最新嘅：

```
church-checkin-setup-v0.1.0.zip
```

### 2.2 解壓

解壓到一個**固定位置**，例如：

```
C:\church-checkin
```

⚠️ 唔好喺 ZIP 內直接執行，亦唔好放喺「下載」資料夾（重開機後路徑可能被清）。

### 2.3 執行安裝

雙擊 `install.bat`，跟指示：

1. 設定管理員密碼（至少 6 位，輸入兩次）
2. 自動建立管理員帳號
3. 自動設定「登入 Windows 後自動啟動」
4. 自動建立桌面捷徑「教會點名後台」
5. 自動啟動並做健康檢查

### 2.4 Windows 提示

| 提示 | 處理 |
|---|---|
| 「Windows 已保護您的電腦」 | 更多資訊 → 仍要執行 |
| 防火牆詢問 node.exe | 勾「私人網路」→ 允許 |
| 防毒隔離 | 將 `C:\church-checkin` 加入排除清單 |

### 2.5 自我檢查

雙擊 `self-test.bat`。見到 `"ok":true` 就代表環境正常。

---

## 3. 手動安裝（開發者）

如果唔用安裝包：

```bat
cd C:\
git clone https://github.com/fatkin1012/church-checkin.git
cd church-checkin
```

需要先安裝 **Node.js 24 LTS**（https://nodejs.org）。

首次設定管理員：

```bat
set ADMIN_PASSWORD=你的密碼
node tools\set-admin.mjs admin
```

啟動：

```bat
set NODE_ENV=production
node server.js
```

---

## 4. 首次登入

- 本機：http://localhost:3000/admin
- 帳號：`admin`
- 密碼：安裝時設定嘅密碼

第一次使用建議：

1. 會員 → 新增會員 / CSV 匯入
2. 聚會 → 建立場次 → 開放點名
3. 投影或貼出 QR code

---

## 5. 安裝 Tailscale

1. https://tailscale.com/download/windows 下載安裝
2. 用 **Personal** 帳號登入
3. 記低電腦嘅 tailnet 名稱：

```bat
tailscale status
```

見到 `https://<機名>.<tailnet>.ts.net` 就啱。

---

## 6. 設定 Serve / Funnel

第一次要先啟用：執行下面指令時如果叫你開網址，去
`https://login.tailscale.com/f/serve?node=...` 撳 **Enable**（同時 Enable HTTPS certificates）。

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

## 7. 多個 admin 帳號

管理後台只限 **tailnet 內嘅裝置**，所以每位 admin 嘅裝置都要裝 Tailscale。

1. 去 https://login.tailscale.com/admin/users → **Invite user**
2. 對方收 email → 安裝 Tailscale → 登入
3. 開 `https://<機名>.<tailnet>.ts.net:8443/admin`

- 免費 Personal 計劃：**3 個 users**（你 + 2 位）
- 建議每位 admin 用**獨立 user**，方便審計同移除
- 系統內所有 admin 共用同一個登入帳號（`admin`）；如要每人獨立帳號，可以再擴充

> 如果 admin 多過 3 位，或者唔想個個裝 Tailscale，可以考慮 Cloudflare Access（email OTP，但需要 domain）。

---

## 8. 開機自動啟動

用安裝包嘅話，`install.bat` 已經設定好（登入 Windows 後自動啟動）。

手動安裝嘅話，用 **Task Scheduler**：

1. 「建立工作」（唔好用「建立基本工作」）
2. 一般：選「不論使用者是否登入都執行」+「以最高權限執行」
3. 觸發程序：啟動時
4. 動作：`C:\church-checkin\start.bat`，開始於 `C:\church-checkin`
5. 設定：失敗時每 1 分鐘重試，最多 3 次

---

## 9. 電源設定（重要）

控制台 → 電源選項：

- 「讓電腦睡眠」：**永不**（插電時）
- 關閉「快速啟動」

如果部機會被關機，**聚會前 15 分鐘要開機**。

---

## 10. 每次聚會流程

1. 開機（或確認已開機）
2. 等約 60 秒
3. 開 `https://<機名>.<tailnet>.ts.net:8443/health` 確認 `"ok":true`
4. `/admin` → 聚會 → 建立場次 → **開放點名**
5. 投影或貼出 QR code
6. 聚會完 → **結束點名**

---

## 11. 備份與還原

- 每日自動備份到 `backups\church-YYYYMMDD.db`，保留 30 日
- 後台首頁可下載最新備份
- **還原**：停止服務 → 用備份檔覆蓋 `data\church.db` → 重新啟動

建議每月複製 `backups\` 到 USB 手指。

---

## 12. 疑難排解

| 症狀 | 檢查 |
|---|---|
| `localhost:3000` 連唔到 | `logs\server.log`；port 有冇被佔用（`netstat -ano | findstr :3000`） |
| 手機掃 QR 連唔到 | `tailscale funnel status`；Tailscale 有冇連線；防火牆有冇阻 node |
| 公開網址 `/admin` 唔係 404 | Funnel 必須指 3001、Serve 指 3000 |
| QR code 顯示 `http://` | 要經 Tailscale Funnel 進入（帶 `X-Forwarded-Proto: https`） |
| 唔記得 admin 密碼 | 用下面指令重設 |

**重設管理員密碼：**

```bat
cd C:\church-checkin
set ADMIN_PASSWORD=新密碼
node\node.exe tools\set-admin.mjs admin
```

---

## 13. 安全須知

- 公開版（3001）係獨立 process，**冇 admin route**
- 管理頁只經 `:8443` Serve，限定 tailnet
- Cookie 喺 HTTPS 下加 `Secure`；HTTP（本機 / LAN）則唔加，方便內網使用
- 公開頁冇 session code 見唔到名單
- 驗證 rate limit：每 IP 每 10 分鐘 20 次；同一會員 5 次失敗鎖 15 分鐘
- 唔好將 `data\`、`backups\`、`logs\` 上傳到任何雲端
