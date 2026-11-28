# Relay — Unified Communications Desktop Shell

Relay brings the full web versions of **WhatsApp**, **Telegram**, **Microsoft Teams**, and **LinkedIn** into one lightweight, native-feeling desktop app powered by **Tauri v2** multi-webview profiles.

## Features

- **Full Platform Functionality**: Uses each platform's official web app (`web.whatsapp.com`, `web.telegram.org/a/`, `teams.microsoft.com`, `linkedin.com/messaging/`) inside native WebView2 / WKWebView child views — complete with full history, media, reactions, corporate M365 SSO, and audio/video calling.
- **Persistent Per-App Sessions**: Each platform gets its own isolated profile directory (`profiles/<platform>`) so logins survive restarts.
- **Live Unread Badges**: Background apps stay alive and push unread badge counts straight to the left rail.
- **Keyboard-First Switching**: `Ctrl+1`–`Ctrl+4` to jump between apps, `Ctrl+K` for the Quick Switcher, `Ctrl+R` to reload, plus a **Sleep Tab** button to free memory on demand.
- **Customizable Sidebar**: Hide unused platforms in **Options** and switch between **Light** and **Dark** themes.

## Development

```bash
npm install
npm run tauri dev
```
