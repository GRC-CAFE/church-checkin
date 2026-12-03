# 教會點名系統 — Spec

> 專案代號：`church-checkin`
> 來源：2026-12-03 Phase 0 訪談（Boss × Hephaestus）
> 狀態：待 Boss 確認 → 拆 tickets → 實作

---

## Problem Statement

教會現時用紙本或口頭點名：效率低、容易漏人、事後冇數據可查（出席率、缺席名單、個人歷史）。會眾以長者為主，唔可以要求佢哋裝 app、開帳號或者記密碼。

教會 IT 條件有限：
- 只有一部 **Windows 電腦**，而且**唔一定長開**（聚會前開機、下班後關機）
- 冇 domain、冇固定公網 IP、冇專責 IT 人員
- 會眾手機用**自己嘅流動數據**，唔會連教會 WiFi

所以系統一方面要可以由公網進入，另一方面資料必須留喺教會本機，唔可以放雲端。

## Solution

一個 self-hosted 點名系統，分兩邊：

**會眾（公開）**：Admin 開啟當日聚會 → 系統產生一次性 session code + QR code → 會眾用手機掃碼 → 首次輸入「手機尾 4 位 + 生日 MMDD」驗證 → cookie 記住呢部裝置 → 之後每次掃碼一按即完成。一部手機可以同時為已綁定嘅家庭成員點名。

**Admin（只限 tailnet）**：登入後管理會員（支援 CSV 匯入）、建立聚會場次、開放/結束點名、睇即時出席與缺席名單、個人歷史、月統計、匯出 CSV、下載備份、健康檢查。

**網絡**：`Tailscale Funnel` 只將 `/checkin/*` 曝光到公網（`https://<host>.<tailnet>.ts.net`）；`/admin/*` 只經 `Tailscale Serve` 喺 tailnet 內可達。零 domain、零 port forwarding、零月費。

## User Stories

### 會眾（點名）

1. As a 會眾, I want to 用手機掃 QR code 就開到點名頁, so that 我唔需要裝 app 或記網址
2. As a 會眾, I want to 喺名單見到自己個名, so that 我唔需要打字搵自己
3. As a 會眾, I want to 用姓名搜尋自己, so that 200 人名單都唔使掃好耐
4. As a 會眾, I want to 首次點名時輸入手機尾 4 位同生日 MMDD, so that 其他人唔可以亂點我
5. As a 會眾, I want to 驗證一次之後唔使再輸入, so that 下次聚會一按就得
6. As a 會眾, I want to 一次過為屋企人點名, so that 唔使逐個掃碼
7. As a 會眾, I want to 見到「點名成功」嘅清楚確認, so that 我肯定冇漏
8. As a 會眾, I want to 重複掃碼唔會重複記錄, so that 我唔會因為手誤而出現兩條紀錄
9. As a 會眾, I want to 喺 code 過期時見到清楚提示, so that 我知道要搵幹事
10. As a 會眾, I want to 字體夠大、步驟少, so that 長者都睇得明、按得到
11. As a 會眾 with 慢網絡, I want to 頁面細、載入快, so that 唔會等好耐
12. As a 會眾 without 智能手機, I want to 由幹事幫我點名, so that 我都計入出席

### Admin（管理）

13. As an admin, I want to 用密碼登入後台, so that 只有授權人員睇到會員資料
14. As an admin, I want to 建立今日聚會場次（類型 + 日期）, so that 每次聚會分開記錄
15. As an admin, I want to 一按「開放點名」, so that 會眾即刻可以掃碼
16. As an admin, I want to 喺螢幕顯示 QR code, so that 會眾容易掃
17. As an admin, I want to 一按「結束點名」, so that 舊 code 即時失效
18. As an admin, I want to 睇即時出席名單同人數, so that 我知現場進度
19. As an admin, I want to 睇缺席名單, so that 我可以跟進關懷
20. As an admin, I want to 新增/修改/停用會員, so that 名單保持準確
21. As an admin, I want to 用 CSV 一次過匯入會員, so that 首次設定唔使逐個打
22. As an admin, I want to 匯入時睇到錯誤報告（缺欄位、重複）, so that 我可以修正
23. As an admin, I want to 為冇生日記錄嘅會員設替代驗證碼, so that 佢哋都用得到
24. As an admin, I want to 處理手機尾 4 位撞號, so that 驗證唔會混淆
25. As an admin, I want to 睇邊部裝置綁咗邊幾個會員, so that 我可以審核異常
26. As an admin, I want to 撤銷某部裝置嘅綁定, so that 遺失手機唔會被人用
27. As an admin, I want to 用「櫃檯模式」幫人代點名, so that 長者唔使驗證
28. As an admin, I want to 睇某會員嘅出席歷史, so that 我可以了解佢嘅參與
29. As an admin, I want to 睇按月/按聚會類型統計, so that 我可以向教會匯報
30. As an admin, I want to 匯出 CSV（Excel 開唔亂碼）, so that 我可以再用 Excel 分析
31. As an admin, I want to 下載資料庫備份, so that 我可以自己保管一份
32. As an admin, I want to 睇健康檢查頁（綠燈/紅燈）, so that 開機後一眼知系統準備好未
33. As an admin, I want to 系統每日自動備份並保留 30 日, so that 唔怕誤刪或壞檔
34. As an admin, I want to 新增第二、第三個 admin 帳號, so that 唔使共用密碼

### 系統 / 營運

35. As the system, I want to 開機自動啟動, so that 幹事唔使識開 command line
36. As the system, I want to 喺冇有效 session code 時拒絕顯示名單, so that 公開網址唔會洩露會員名單
37. As the system, I want to 限制驗證嘗試次數, so that 有人估唔到別人嘅尾 4 位同生日
38. As the system, I want to 記錄所有 admin 操作（審計 log）, so that 有問題可以追溯
39. As the system, I want to 喺斷網時顯示友善錯誤, so that 會眾知道要搵幹事而唔係以為自己撳錯

## Implementation Decisions

### 架構

- **Runtime**：Node.js 24（LTS），單一 process。
- **DB**：Node 內建 `node:sqlite`（已實測可用），零原生依賴、零編譯。
- **前端**：Server-rendered HTML + 少量 vanilla JS。**冇 framework、冇 build step。**
- **樣式**：單一 CSS 檔，大字體（base 18–20px）、高對比、按鈕最小 48px 高。
- **語言**：介面繁體中文。

### 資料模型

```
members(id, name, english_name, gender, phone, birthday_mmdd,
        group_id, status, note, fallback_code, created_at, updated_at)
groups(id, name)                       -- v1 只作標籤，無獨立 UI
group_members(group_id, member_id)     -- 預留查經班
sessions(id, type, title, service_date, opens_at, closes_at,
         status, code, created_by, created_at)
attendance(id, session_id, member_id, checked_at, method, device_id,
           UNIQUE(session_id, member_id))
devices(id, token_hash, label, created_at, last_seen_at, revoked_at)
device_members(device_id, member_id, verified_at)
admins(id, username, password_hash, created_at, last_login_at)
audit_log(id, actor_type, actor_id, action, detail_json, created_at)
registrations(...)                     -- 預留，v1 無 UI
```

- `status`：`active` / `inactive`（離職、移民）。
- `birthday_mmdd`：4 位字串（例：`0512`）；可為 NULL（→ 用 `fallback_code`）。
- `attendance.method`：`self` / `counter`。
- `sessions.type`：`worship` / `prayer` / `bible_study` / `other`。

### 驗證與裝置綁定

- 驗證因子：**手機尾 4 位 + 生日 MMDD**（兩個都要對）。冇生日 → 用 admin 設定嘅 4 位 `fallback_code`。
- 驗證成功後，server 建立 `device` 記錄，並簽發 cookie：
  - 值 = `device_id` + HMAC-SHA256 簽名（secret 存 DB/config）
  - 屬性：`HttpOnly; Secure; SameSite=Lax; Max-Age=180 日`
  - Server 只存 `token_hash`，唔存原文
- `device_members` 記錄「呢部裝置可以為邊幾個會員點名」。首次驗證自己後，可喺同一裝置再驗證家庭成員（每人一次）。
- Admin 可撤銷裝置 → cookie 即刻失效。

### 場次與 code

- 每次聚會一個 `session`，`code` 為 6 位（32 字元 alphabet，排除 `0/O/1/I`）。
- 同一時間只可以有一個 `status=open` 嘅 session（避免 QR 混淆）。
- 公開網址：`/c/<code>`。冇有效 code → 唔顯示任何名單，只顯示「請重新掃碼」。
- 結束點名 → `status=closed`，舊 URL 即時失效。
- QR 由 admin 頁即時以 SVG 產生（本地產生，唔經第三方服務）。

### Admin 認證

- 帳號存 `admins` 表，密碼用 `node:crypto` `scrypt` 加鹽雜湊。
- 登入後簽發 HttpOnly session cookie（與裝置 cookie 分開），有效期 12 小時。
- 首個 admin 由首次啟動時以環境變數或一次性 setup 頁建立。
- 網絡層再加一重：`/admin/*` 只經 Tailscale Serve（tailnet）可達，Funnel 唔會曝光。

### CSV

- **匯入**：接受 UTF-8 / UTF-8 BOM；欄位 `name, english_name, gender, phone, birthday_mmdd, group, status, note`；缺欄位可接受；先 dry-run 出報告（新增 / 更新 / 錯誤），確認後才寫入。
- **匯出**：UTF-8 with BOM（Excel 直接開唔亂碼），欄位同上，另加出席相關欄位（按報表而定）。

### 備份

- 每日一次（首次啟動後 24h 起）用 SQLite backup API 複製到 `backups/`，檔名帶日期。
- 保留 30 日，自動刪舊。
- Admin 頁可即時下載 `.db`。

### 部署（Windows）

- `start.bat`：設定 `NODE_ENV=production`、啟動 `node server.js`。
- Windows Task Scheduler：`At startup` 執行 `start.bat`（唔需要登入）。
- 電源：插電時永不睡眠、關閉「快速啟動」以免服務未起。
- Tailscale：Windows service 自動啟動；`tailscale funnel` + `tailscale serve` 設定寫入 `docs/DEPLOY.md`。
- 健康檢查：`GET /health` 回傳 DB 可寫、磁碟空間、最後備份時間、session 狀態。

### 安全

- 所有輸入驗證與參數化 SQL（`node:sqlite` prepared statements）。
- 公開頁 rate limit：每 IP 每 10 分鐘最多 20 次驗證嘗試；同一會員連續失敗 5 次鎖 15 分鐘。
- 回應加基本 security headers（CSP、X-Content-Type-Options、Referrer-Policy）。
- 唔會喺公開頁列出全體會員姓名，除非帶有效且未過期嘅 session code。
- 審計 log 記錄：admin 登入、會員新增/修改/刪除、場次開關、CSV 匯入、備份下載、裝置撤銷。

### 測試 seam

- **單一 seam：HTTP**。測試用 `supertest`-style 直接打 app（唔開真 port），配 temp SQLite 檔。
- 純函數（驗證比對、code 產生、CSV 解析）另外做 unit test。
- 唔為 v1 寫 browser E2E；UI 以 HTTP 層覆蓋 + 手動 smoke test。

## Testing Decisions

- 好嘅測試：只測**外部行為**（HTTP request → response / DB 狀態），唔測內部函數呼叫次序。
- 必測清單：
  1. 冇 code / 錯 code / 已關閉 session → 403 且唔洩露名單
  2. 首次驗證成功 → 建立 device + cookie + binding
  3. 驗證失敗（尾 4 位錯 / 生日錯 / 鎖定）→ 401
  4. 重複點名 → 200 但只有一條 attendance
  5. 一部裝置為多個已綁定會員點名 → 全部記錄
  6. 櫃檯模式 → method=`counter`
  7. Admin 未登入 → 401；登入後 → 200
  8. CSV 匯入 dry-run 報告正確；確認後資料正確
  9. CSV 匯出有 BOM 且欄位正確
  10. 關閉 session 後，舊 code 立即 403
  11. 裝置撤銷後，舊 cookie 失效
- 測試 DB 每次用獨立 temp 檔，跑完刪除。

## Out of Scope（v1）

- 離線模式 / PWA / 本地暫存同步
- 活動報名 UI（只預留 schema）
- 查經班管理 UI（只預留 `groups`）
- Google Drive / 雲端備份
- 公網 IP、port forwarding、自訂 domain
- 多語言介面
- SMS / WhatsApp / Email 通知
- 付款 / 收費
- 出席圖表（v1 只做數字統計表）

## Further Notes

### 詞彙表

| 詞 | 意思 |
|---|---|
| 會員 Member | 教會登記在冊嘅人 |
| 聚會場次 Session | 一次具體嘅聚會（例：2026-12-06 主日崇拜） |
| 點名 Check-in | 標記某會員出席某場次 |
| 裝置綁定 Device Binding | 某部手機已被驗證可為某幾個會員點名 |
| 櫃檯模式 Counter Mode | 幹事喺後台代會員點名 |
| Session code | 每次聚會嘅 6 位一次性代碼，QR 內容之一 |

### 待部署時確認

- 教會電腦嘅 Windows 版本、RAM、管理員權限
- 教會有冇 Tailscale 帳號（免費 Personal 計劃，3 users；2–3 個 admin 剛好）
- 教會寬頻上傳穩定性
- 實際會員人數與 CSV 樣本

### 風險

- 部機唔長開：漏開機 = 當日點名失效 → 用健康檢查頁 + 紙本補救
- Tailscale 免費計劃 3 users：如果 admin 超過 3 人，需要共用帳號或升級
- 長者首次驗證可能出錯 → 櫃檯模式兜底
