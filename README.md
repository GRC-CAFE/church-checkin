# church-checkin

教會聚會點名系統（self-hosted）。

- 會眾：手機掃 QR → 揀名 → 一按點名（首次需驗證手機尾 4 位 + 生日 MMDD）
- 後台：會員管理、聚會場次、即時出席/缺席、個人歷史、月統計、CSV 匯出、備份
- 部署：教會 Windows 電腦 + Tailscale（Funnel 公開 `/checkin/*`，Serve 限 tailnet `/admin/*`）
- 技術：Node.js 24 + 內建 `node:sqlite`，server-rendered HTML，無 build step

## 文件

- [Spec](docs/SPEC.md)
- [Tickets](docs/TICKETS.md)
- 部署（待寫）：`docs/DEPLOY.md`

## 狀態

Phase 0 訪談完成，Phase 1 spec/tickets 進行中。
