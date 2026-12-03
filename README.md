# church-checkin

教會聚會點名系統（self-hosted）。

- 會眾：手機掃 QR → 揀名 → 一按點名（首次需驗證手機尾 4 位 + 生日 MMDD）
- 後台：會員管理、聚會場次、即時出席/缺席、個人歷史、月統計、CSV 匯出、備份
- 部署：教會 Windows 電腦 + Tailscale（Funnel 公開 `/checkin/*`，Serve 限 tailnet `/admin/*`）
- 技術：Node.js 24 + 內建 `node:sqlite`，server-rendered HTML，無 build step

## 文件

- [Spec](docs/SPEC.md)
- [Tickets](docs/TICKETS.md)
- [部署指南](docs/DEPLOY.md)

## 本機試跑

```bash
ADMIN_PASSWORD=你的密碼 NODE_ENV=development npm start
# http://localhost:3000/health
# http://localhost:3000/admin
```

測試：`npm test`

## 兩個入口

- 公開（會眾）：`/c/<code>`，獨立 process，冇 admin route
- 管理（tailnet）：`:8443/admin`，只限已登入 Tailscale 嘅裝置

## 狀態

v0.1.0 — Tickets 01–14 已實作，63 個測試全綠。
已通過真手機掃碼測試（Tailscale Funnel）。待教會 Windows 機部署。
