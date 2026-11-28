# Relay — Unified Native Desktop Messaging

Relay centralizes **WhatsApp**, **Telegram**, **Microsoft Teams (Work/School M365)**, and **LinkedIn** into one fast, native-feeling desktop app — with no embedded webview tabs.

## Architecture

- **Desktop Shell (`src-tauri/`)**: Tauri v2 native window (`titleBarStyle: Overlay` on macOS, lightweight Rust shell).
- **Frontend (`src/`)**: React + TypeScript + Vanilla CSS design system with Light & Dark modes, 3-pane layout, `⌘K` Quick Switcher, reactions, reply quotes, and collapsible contact inspector.
- **Local Unified Backend (`server/`)**: Express + WebSocket + SQLite (`node:sqlite` in `data/relay.db`) with direct protocol connectors:
  - **WhatsApp** (`server/connectors/whatsapp.ts`): `@whiskeysockets/baileys` Linked Device QR pairing.
  - **Telegram** (`server/connectors/telegram.ts`): Official MTProto (`telegram` / GramJS) with phone + OTP + 2FA.
  - **Microsoft Teams** (`server/connectors/teams.ts`): Supports **Session Token** (`skypetoken`, works even when corporate IT blocks third-party Azure AD apps) and **Microsoft Graph Device Code OAuth**.
  - **LinkedIn** (`server/connectors/linkedin.ts`): Voyager messaging API via your own `li_at` + `JSESSIONID` session cookies.

## Running Locally

```bash
npm install

# Run local backend (port 3456) + Vite frontend (port 5173)
npm run dev

# Or launch as a native Tauri desktop app (requires Rust + Tauri CLI)
npm install -D @tauri-apps/cli
npm run tauri dev
```

## Connecting Your Accounts

Click the **Plug** icon in the bottom-left rail (or press `⌘K` → *Manage Platform Connections*):

1. **WhatsApp**: Click **Generate WhatsApp QR Code** and scan from *WhatsApp → Settings → Linked Devices*.
2. **Telegram**: Get a personal `API ID` & `API Hash` from [my.telegram.org](https://my.telegram.org), enter your phone number, and confirm the login code.
3. **Microsoft Teams (Work / School)**:
   - *IT-Friendly Session Token*: Sign into `teams.microsoft.com`, open DevTools → Network, copy the `skypetoken` from any request's `Authentication` header, and paste it in Relay.
   - *Graph OAuth*: Enter your Entra ID Tenant ID & App Client ID (`Chat.ReadWrite`) and complete Device Code sign-in.
4. **LinkedIn**: Open `linkedin.com`, copy the `li_at` and `JSESSIONID` cookies from DevTools → Application → Cookies, and paste them in Relay.
