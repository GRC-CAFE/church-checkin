# Tickets — church-checkin

> 由 `docs/SPEC.md` 拆出。每張係 tracer-bullet 垂直切片，可以獨立交付同驗證。
> 狀態：`ready-for-agent`

---

## 01 — Walking skeleton

**What to build:** 一個起得到嘅 Node 伺服器 + SQLite schema/migration + `/health` + 測試骨架。呢張交付「系統有生命跡象」：開機有 web server、DB 建好、測試跑得。

**Blocked by:** None（可以即刻開始）

**Acceptance criteria**

- [ ] `npm start` 起 server（預設 port 3000，可用 `PORT` 覆寫）
- [ ] 首次啟動自動建立 DB 及 SPEC 內所有表
- [ ] `GET /health` 回 200 JSON：DB 可寫、磁碟空間、最後備份時間、目前 open session
- [ ] `npm test` 用 Node 內建 test runner 跑得，至少有一個 HTTP 測試
- [ ] DB 路徑可用 env 覆寫（測試用 temp 檔）

---

## 02 — Admin 認證

**What to build:** 首個 admin 帳號建立、登入/登出、12 小時 session cookie。未登入入唔到任何 `/admin/*`。

**Blocked by:** 01

**Acceptance criteria**

- [ ] 首次啟動（無 admin）提供一次性 setup，或由 `ADMIN_PASSWORD` env 建立
- [ ] 密碼用 `scrypt` 加鹽雜湊，DB 內無明文
- [ ] `POST /admin/login` 成功 → 設 HttpOnly session cookie；失敗 401
- [ ] 未登入訪問 `/admin/*` → 302 去登入頁
- [ ] 登出清除 cookie
- [ ] 測試：錯密碼、正確密碼、未登入訪問

---

## 03 — 會員 CRUD

**What to build:** 後台會員列表（搜尋、分頁）、新增、修改、停用。欄位依 SPEC。

**Blocked by:** 02

**Acceptance criteria**

- [ ] 列表顯示姓名、電話、組別、狀態；可搜尋
- [ ] 新增/修改表單驗證：姓名必填、生日必須 4 位數字（或留空）
- [ ] 停用會員唔會出現在公開點名名單
- [ ] 所有寫入用 prepared statement
- [ ] 測試：CRUD happy path + 驗證失敗

---

## 04 — CSV 匯入 / 匯出

**What to build:** 會員 CSV 匯入（先 dry-run 報告，確認後寫入）同會員 CSV 匯出。

**Blocked by:** 03

**Acceptance criteria**

- [ ] 接受 UTF-8 及 UTF-8 BOM
- [ ] 欄位：`name, english_name, gender, phone, birthday_mmdd, group, status, note`；缺欄位可接受
- [ ] Dry-run 報告：新增 / 更新 / 錯誤（缺姓名、格式錯、疑似重複）
- [ ] 確認後才寫入 DB
- [ ] 匯出 CSV 帶 BOM，Excel 開啟唔亂碼
- [ ] 測試：正常檔、缺欄位、重複、BOM

---

## 05 — 聚會場次 + QR

**What to build:** Admin 建立聚會場次（類型、標題、日期）、開放/結束點名、產生 6 位一次性 code、顯示 QR。

**Blocked by:** 02

**Acceptance criteria**

- [ ] 可建立場次；類型：崇拜 / 祈禱會 / 查經班 / 其他
- [ ] 同一時間只可以有一個 `open` 場次（開新會自動提示關舊）
- [ ] code 6 位，排除 `0/O/1/I`，全局唯一
- [ ] 開放 → code 生效；結束 → code 即時失效
- [ ] QR 以本地 SVG 產生，內容為 `<public base>/c/<code>`
- [ ] 測試：開/關狀態、code 唯一、QR 內容

---

## 06 — 公開點名頁

**What to build:** `/c/<code>` 驗證 code 後顯示會員名單、搜尋、選擇。無效 code 唔會洩露任何名單。

**Blocked by:** 05, 03

**Acceptance criteria**

- [ ] 有效且 open 嘅 code → 顯示 active 會員名單
- [ ] 支援中文姓名及英文名搜尋
- [ ] 選擇會員後進入驗證步驟
- [ ] 無效／已關閉／不存在 → 403 通用頁，無名單、無會員數
- [ ] 頁面總大小 < 100 KB（慢網絡可用）
- [ ] 測試：有效、過期、亂打 code

---

## 07 — 首次驗證 + 裝置綁定

**What to build:** 驗證表單（手機尾 4 位 + 生日 MMDD，或 `fallback_code`），成功後建立裝置、簽發 cookie、記錄 binding。

**Blocked by:** 06

**Acceptance criteria**

- [ ] 正確 → 建立 device、設 cookie（HttpOnly, Secure, SameSite=Lax, 180 日）
- [ ] cookie 值含 HMAC 簽名；server 只存 token hash
- [ ] 錯誤 → 401，訊息唔透露係邊一項錯
- [ ] 同一會員連續失敗 5 次 → 鎖 15 分鐘
- [ ] 驗證成功後，該裝置可為該會員點名
- [ ] 測試：正確、錯尾 4 位、錯生日、鎖定、cookie 屬性

---

## 08 — 提交點名 + 去重 + 家庭多選

**What to build:** 提交點名（自己 + 已綁定家庭成員）、成功頁、重複提交唔會雙計。

**Blocked by:** 07

**Acceptance criteria**

- [ ] 寫入 attendance，`method=self`
- [ ] `UNIQUE(session_id, member_id)`；重複提交回 200 同一結果，唔會新增紀錄
- [ ] 只可以為已綁定該裝置嘅會員點名
- [ ] 成功頁清楚列出已點名嘅名字同時間
- [ ] 測試：單人、多人、重複、未綁定會員

---

## 09 — 櫃檯模式

**What to build:** Admin 喺場次頁搜尋會員並代為點名（`method=counter`），俾冇手機嘅人。

**Blocked by:** 05, 03

**Acceptance criteria**

- [ ] Admin 搜尋會員 → 一按即點名
- [ ] 已出席者顯示「已點名」而唔會重複寫入
- [ ] 記錄 `method=counter` 及操作 admin
- [ ] 測試：代點、重複、權限

---

## 10 — 即時出席 + 缺席名單

**What to build:** 場次頁顯示即時出席名單、人數、缺席名單。

**Blocked by:** 08

**Acceptance criteria**

- [ ] 出席名單顯示姓名、時間、方式（自助/櫃檯）
- [ ] 顯示總出席人數
- [ ] 缺席 = 所有 active 會員 − 已出席
- [ ] 頁面每 30 秒自動刷新（或提供刷新按鈕）
- [ ] 測試：出席/缺席計算、counter 記錄計算在內

---

## 11 — 個人歷史 + 統計 + 報表 CSV

**What to build:** 個人出席歷史、按月及按聚會類型統計、報表 CSV 匯出。

**Blocked by:** 10

**Acceptance criteria**

- [ ] 個人頁列出過去場次：日期、聚會、出席/缺席
- [ ] 月度統計：出席次數 / 總場次 / 出席率
- [ ] 可按聚會類型分組
- [ ] 匯出 CSV 帶 BOM，Excel 正常
- [ ] 測試：統計數字正確（含邊界：無聚會月份）

---

## 12 — 備份

**What to build:** 每日自動備份、保留 30 日、admin 可下載 `.db`。

**Blocked by:** 01, 02

**Acceptance criteria**

- [ ] 每日一次使用 SQLite backup API 複製到 `backups/`
- [ ] 檔名含日期；自動刪除超過 30 日
- [ ] `GET /admin/backup` 可下載最新 `.db`
- [ ] `/health` 顯示最後備份時間
- [ ] 測試：備份產生、舊檔清理、下載

---

## 13 — 部署（Windows + Tailscale）

**What to build:** `start.bat`、Windows Task Scheduler 設定、Tailscale Funnel/Serve 設定文件、實機 smoke test checklist。

**Blocked by:** 05

**Acceptance criteria**

- [ ] `start.bat` 雙擊即可啟動（唔需要 command line 知識）
- [ ] `docs/DEPLOY.md` 逐步指示：安裝 Node、Tailscale、Task Scheduler、電源設定
- [ ] Tailscale 設定只公開 `/checkin/*`；`/admin/*` 限 tailnet
- [ ] 文件包含健康檢查頁使用說明
- [ ] 實機 checklist：開機 → 綠燈 → 掃碼 → 點名 → 報表

---

## 14 — 安全加固

**What to build:** Rate limit、security headers、審計 log、裝置撤銷 UI。

**Blocked by:** 08, 02

**Acceptance criteria**

- [ ] 公開驗證端點：每 IP 每 10 分鐘最多 20 次
- [ ] 回應加 CSP、X-Content-Type-Options、Referrer-Policy
- [ ] 審計 log 記錄：admin 登入、會員異動、場次開關、CSV 匯入、備份下載、裝置撤銷
- [ ] Admin 可查看裝置綁定清單並撤銷
- [ ] 撤銷後，舊 cookie 即刻失效
- [ ] 測試：rate limit、headers、撤銷後訪問

---

## 依賴圖

```
01 ─┬─ 02 ─┬─ 03 ── 04
    │      ├─ 05 ─┬─ 06 ── 07 ── 08 ── 10 ── 11
    │      │      ├─ 09
    │      │      └─ 13
    │      └─ 12
    └──────────── 14 (亦需 08)
```
