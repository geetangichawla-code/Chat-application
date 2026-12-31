# ChatApp

**A real-time team chat workspace — channels, direct messages, replies, reactions, attachments, pins and read receipts — built with Spring Boot, React and WebSocket (STOMP).**

![ChatApp — main chat view](docs/screenshots/03-weekend-chat.png)

> **Run it locally:** start the app (see [Getting started](#getting-started)) and open **[http://localhost:8080](http://localhost:8080)** in your browser.

---

## Screenshots

| Sign in | Welcome |
| --- | --- |
| ![Sign in page](docs/screenshots/01-sign-in.png) | ![Welcome page](docs/screenshots/02-welcome.png) |

| Message actions & emoji reactions | Pinned messages |
| --- | --- |
| ![Message actions menu](docs/screenshots/04-message-actions.png) | ![Pinned messages popover](docs/screenshots/05-pinned-messages.png) |

| Search across rooms | Saved messages |
| --- | --- |
| ![Search overlay](docs/screenshots/07-search.png) | ![Saved messages modal](docs/screenshots/06-saved-messages.png) |

| Private channel members | Midnight dark theme |
| --- | --- |
| ![Private channel members modal](docs/screenshots/08-private-members.png) | ![Dark theme](docs/screenshots/09-dark-theme.png) |

<p align="center">
  <img src="docs/screenshots/10-mobile.png" width="300" alt="ChatApp on a mobile screen" />
  <br />
  <em>Responsive mobile layout</em>
</p>

---

## Features

- **Accounts & secure auth** — register / sign in with email and password, BCrypt password hashing, JWT-protected REST and WebSocket channels.
- **Channels** — public channels and private, invite-only channels with owner-managed membership; edit channel name and topic, or delete a channel.
- **Direct messages** — 1:1 conversations with online presence.
- **Real-time messaging** — WebSocket (STOMP over SockJS) with optimistic sending, delivery ticks and live typing indicators.
- **Replies** — quote any message to keep context; click the quote to jump back to the original.
- **Emoji reactions** — react to messages with live-updating counts.
- **Attachments** — image previews with a lightbox and downloadable files up to 10 MB.
- **Mentions** — `@` autocomplete with highlighted mentions.
- **Pins** — pin important messages; a pinned bar shows the latest pin and a popover lists them all.
- **Saved messages** — a private bookmark list for each user.
- **Search** — search messages across your rooms with keyboard navigation.
- **Read receipts & unread counts** — "Seen by" markers, read state per room and unread badges in the sidebar.
- **Presence** — live online/offline status for members.
- **Themes & layout** — dark mode, four chat canvas themes, and a responsive layout with a mobile drawer.

## Tech stack

| Layer | Technology |
| --- | --- |
| Backend | Java 17, Spring Boot 4 (Web MVC, Security, Data JPA, WebSocket), JWT (jjwt), Lombok |
| Frontend | React 19, TypeScript, Vite, `@stomp/stompjs` + `sockjs-client`, `lucide-react` |
| Database | PostgreSQL (`ddl-auto=update` keeps the schema in sync) |
| Build | Maven Wrapper (`mvnw` / `mvnw.cmd`) and npm |

## Getting started

### Prerequisites

- **Java 17+**
- **PostgreSQL** running on `localhost:5432`
- **Node.js 20+** — only needed if you want to rebuild the frontend (a production build is already served from `src/main/resources/static`)

### 1. Create the database

```sql
CREATE DATABASE chatdb;
```

Tables are created and updated automatically by Hibernate on startup.

### 2. Set environment variables

`DB_PASSWORD` is required (it holds the password of the `postgres` user):

```powershell
# PowerShell
$env:DB_PASSWORD = "your-postgres-password"
.\mvnw.cmd spring-boot:run
```

```bash
# macOS / Linux
export DB_PASSWORD="your-postgres-password"
./mvnw spring-boot:run
```

### 3. Open the app

Go to **[http://localhost:8080](http://localhost:8080)**, create an account, and start chatting.

### Frontend development

```bash
cd frontend
npm install
npm run dev      # http://localhost:5173 — proxies /api and /ws to http://localhost:8080
npm run build    # type-checks and writes the production bundle to src/main/resources/static
```

### Configuration

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DB_PASSWORD` | Yes | — | Password for the `postgres` database user |
| `JWT_SECRET` | Recommended in production | Random key per start | HMAC signing secret (at least 32 bytes). Set it to keep sessions valid across restarts |
| `JWT_EXPIRATION_MS` | No | `86400000` (24 h) | Token lifetime in milliseconds |
| `APP_ALLOWED_ORIGINS` | No | `http://localhost:8080`, `http://127.0.0.1:8080`, `http://localhost:5173`, `http://127.0.0.1:5173` | Comma-separated origins allowed on the WebSocket/SockJS endpoint |
| `UPLOAD_DIR` | No | `uploads` | Folder where chat attachments are stored |

Database URL and username are set in [`src/main/resources/application.properties`](src/main/resources/application.properties) (`jdbc:postgresql://localhost:5432/chatdb`, user `postgres`).

## Project structure

```text
src/main/java/com/chat/chat_app/
  config/        Security, WebSocket (STOMP) and CORS configuration
  controller/    REST endpoints: auth, rooms, DMs, members, files, pins, saved, search, reads, presence
  dto/           Request / response payloads
  model/         JPA entities (User, ChatRoom, Message, FileAttachment, …)
  repository/    Spring Data JPA repositories
  security/      JWT filter and token utilities
  service/       Business logic
src/main/resources/static/   Production frontend bundle served by Spring Boot
frontend/                    React + TypeScript source (Vite)
docs/screenshots/            Images used in this README
```
