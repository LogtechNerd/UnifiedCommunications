# Relay — Unified Communications Desktop Shell

Relay brings the full web versions of **WhatsApp**, **Telegram**, **Microsoft Teams**, **LinkedIn**, and your **Email Accounts** (**Personal Gmail**, **Google Workspace**, and **Microsoft Outlook**) into one lightweight, native-feeling desktop app powered by **Tauri v2** multi-webview profiles.

## Features

- **Full Platform Functionality**: Uses each service's official web app (`web.whatsapp.com`, `web.telegram.org/a/`, `teams.microsoft.com`, `linkedin.com/messaging/`, `mail.google.com`, `outlook.office.com`, `outlook.live.com`) inside native WebView2 / WKWebView child views — complete with full history, media, reactions, corporate M365/Google SSO, and audio/video calling.
- **Multi-Account Email Support**: Add multiple email accounts (e.g. Personal Gmail, Professional Google Workspace, and Work Outlook) with custom names and sidebar tags. Each account gets its own isolated profile directory (`profiles/<account_id>`) so Personal and Work accounts stay signed in simultaneously without cookie conflicts.
- **Chat Hub Landing Page**: Optionally start on a summary Hub (`Ctrl+0`) showing live unread counts and sign-in status across your enabled chat apps (excluding email), with staggered background auto-loading on startup so you know where to jump first.
- **Live Unread Badges**: Background apps and inboxes stay alive and push unread badge counts straight to the left rail.
- **Keyboard-First Switching**: `Ctrl+0` for the Chat Hub, `Ctrl+1`–`Ctrl+9` to jump between apps and email accounts, `Ctrl+K` for the Quick Switcher, `Ctrl+R` to reload, plus a **Sleep Tab** button to free memory on demand.
- **Customizable Sidebar**: Add/remove email accounts, hide unused platforms in **Options**, and switch between **Light** and **Dark** themes.

## Development

```bash
npm install
npm run tauri dev
```
