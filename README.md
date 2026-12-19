# FraudGuard

Учебное веб-приложение интернет-банка с переводами между картами, на котором отрабатываются
методы защиты: верификация пользователей, двухфакторная аутентификация, обнаружение
мошеннических операций и защита от DoS-атак. Выполнено в рамках дисциплины
«Технологии и методы программирования».

- **Клиент:** React 19 + TypeScript + Vite
- **Сервер:** Node.js 22 + Express 4 + TypeScript
- **Данные:** PostgreSQL 16, Redis 7 (общие счётчики лимитов и блокировок), Mailpit (тестовая почта)
- **Развёртывание:** Docker Compose, обратный прокси nginx с TLS

> Все сценарии атак из каталога `scripts/` запускаются только против собственного стенда
> на localhost. Адреса почты и номера карт в проекте вымышленные.

## Возможности

| Область | Что реализовано |
|---|---|
| Регистрация | Проверка данных схемой zod, пароль хешируется scrypt с солью, подтверждение email одноразовой ссылкой; ответы не раскрывают, существует ли учётная запись |
| Вход и сеанс | JWT в cookie `access` с флагами HttpOnly, SameSite=Strict (Secure в production) |
| 2FA | TOTP по RFC 6238 (окно ±1 шаг), секрет зашифрован AES-256-GCM, повторное использование кода блокируется |
| Обнаружение атак | Блокировка учётной записи после 5 неудачных входов, блокировка IP при переборе учётных данных, вход с нового устройства, журнал событий безопасности |
| Антифрод | 13 правил оценки риска перевода → `allow` / `review` / `block`; подтверждение кодом TOTP или аналитиком; заморозка после 3 блокировок за сутки |
| Панель аналитика | Операции на проверке, заблокированные IP, замороженные учётные записи, журнал событий (роль `admin`) |
| Защита от DoS | helmet, лимит тела 10 КБ, тайм-ауты Node.js, лимиты частоты в Redis; на стенде дополнительно nginx: `limit_req`, `limit_conn`, тайм-ауты, TLS 1.2+ |

Правила антифрод-системы: `AMOUNT_ANOMALY`, `VELOCITY`, `NEW_DEVICE`, `UNKNOWN_DEVICE`,
`NEW_NETWORK`, `NEW_RECIPIENT`, `NEW_ACCOUNT`, `DRAIN_BALANCE`, `LARGE_FIRST_TRANSFERS`,
`RECENT_LOGIN_FAILURES`, `NIGHT_TIME`, `ROUND_AMOUNT`, `MULTIPLE_RECIPIENTS`.
Пороги решения: риск < 30 – `allow`, 30–69 – `review`, ≥ 70 – `block`.

## Структура проекта

```
fraudguard/
├── client/                 клиент React + TypeScript (Vite)
├── server/                 сервер Express + TypeScript
│   ├── src/routes/         auth, transfers, admin
│   ├── src/security/       пароли, TOTP, шифрование, сеансы
│   ├── src/services/       fraudEngine, loginGuard, deviceTracker, журнал событий, почта
│   ├── src/middleware/     лимиты частоты, блокировка IP, проверка данных, авторизация
│   └── Dockerfile          многоэтапная сборка образа
├── deploy/
│   ├── docker-compose.yml  защищённый стенд (nginx + api + db + redis + mailpit)
│   ├── dev-compose.yml     только db, redis и mailpit для режима разработки
│   ├── .env.example        шаблон секретов стенда
│   ├── gen-cert.sh         самоподписанный сертификат для localhost
│   └── nginx/              Dockerfile, nginx.conf, snippets/
└── scripts/                simulate.mjs, slow-headers.mjs – испытания защиты
```

## Запуск защищённого стенда (Docker)

Нужны Docker Desktop (или Docker Engine 24+ с Compose v2) и OpenSSL.

```bash
cd deploy
cp .env.example .env          # замените все значения change-me:
openssl rand -hex 32          #   JWT_SECRET, DATA_KEY (ровно 64 hex-символа)
openssl rand -base64 18       #   DB_PASSWORD, REDIS_PASSWORD, ADMIN_PASSWORD
./gen-cert.sh                 # создаёт nginx/certs/server.crt и server.key
docker compose up -d --build
docker compose ps             # все сервисы должны быть running (healthy)
```

| Адрес | Что открывается |
|---|---|
| https://localhost | приложение (http://localhost перенаправляет на HTTPS) |
| http://localhost:8025 | Mailpit – письма подтверждения email |

Браузер предупредит о самоподписанном сертификате: добавьте исключение или импортируйте
`deploy/nginx/certs/server.crt` в доверенные корневые сертификаты.

Учётная запись администратора создаётся при первом запуске из `ADMIN_EMAIL` и
`ADMIN_PASSWORD` файла `.env`. Остальные пользователи регистрируются через интерфейс,
ссылка подтверждения приходит в Mailpit.

Порты 80 и 443 должны быть свободны. База данных, Redis и сервер API находятся во внутренней
сети `backend` и с хоста недоступны.

```bash
docker compose logs -f api       # журнал сервера (события безопасности в формате JSON)
docker compose up -d --scale api=3 && docker compose restart nginx   # три экземпляра API
docker compose stop              # остановить, данные сохраняются в томе pgdata
docker compose down -v           # удалить стенд вместе с данными
```

## Режим разработки

Нужен Node.js 22.

```bash
# 1. PostgreSQL, Redis и Mailpit
cd deploy && docker compose -f dev-compose.yml up -d

# 2. Сервер: http://localhost:3000
cd server && npm install && npm run dev

# 3. Клиент: http://localhost:5173 (запросы /api проксируются на сервер)
cd client && npm install && npm run dev
```

Письма режима разработки – в Mailpit на http://localhost:8026. Режим разработки и защищённый
стенд можно запускать одновременно: у них разные базы данных и не пересекаются порты.

Сервер работает без файла `.env` со значениями по умолчанию для разработки
(`server/src/config.ts`). При необходимости создайте `server/.env`:

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `DATABASE_URL` | `postgres://fraudguard:fraudguard@localhost:5432/fraudguard` | PostgreSQL |
| `REDIS_URL` | `redis://localhost:6379` | Redis |
| `JWT_SECRET` | значение для разработки | подпись JWT |
| `DATA_KEY` | значение для разработки | ключ AES-256 для секретов TOTP (64 hex-символа) |
| `APP_URL` | `http://localhost:5173` | адрес в ссылках из писем |
| `SMTP_HOST`, `SMTP_PORT` | `127.0.0.1`, `1025` | почтовый сервер (Mailpit) |
| `TRUST_PROXY` | `0` | число доверенных прокси перед сервером (`1` за nginx) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | `admin@fraudguard.local`, значение для разработки | администратор |

Значения по умолчанию предназначены только для локальной разработки.

## API

| Метод и путь | Назначение |
|---|---|
| `POST /api/auth/register` | регистрация (ответ всегда 202) |
| `POST /api/auth/verify-email` | подтверждение email по токену из письма |
| `POST /api/auth/login` | вход; при включённой 2FA возвращает `mfaToken` |
| `POST /api/auth/login/totp` | второй шаг входа с кодом TOTP |
| `POST /api/auth/logout`, `GET /api/auth/me` | выход, текущий пользователь |
| `POST /api/auth/2fa/setup`, `POST /api/auth/2fa/enable` | настройка 2FA: QR-код, включение кодом |
| `GET /api/transfers`, `POST /api/transfers` | история и создание перевода с оценкой риска |
| `POST /api/transfers/:id/confirm` | подтверждение перевода на проверке кодом TOTP |
| `GET /api/admin/...` | статистика, операции на проверке, блокировки, журнал событий (роль `admin`) |
| `POST /api/admin/transfers/:id/approve` / `reject` | решение аналитика по переводу |
| `GET /api/health` | состояние сервера, базы данных и Redis |

## Испытания защиты

```bash
cd scripts
export NODE_EXTRA_CA_CERTS=../deploy/nginx/certs/server.crt

node simulate.mjs bruteforce <email> [slow]   # подбор пароля (slow – 1 попытка в 7 с)
node simulate.mjs stuffing                     # перебор разных email с одного IP
node simulate.mjs spoof                        # подмена IP заголовком X-Forwarded-For
node simulate.mjs fraud <email> <password>     # обычные, подозрительные и мошеннические переводы
node slow-headers.mjs localhost 80             # медленная передача заголовков (Slowloris)
```

По умолчанию скрипты обращаются к `https://localhost`; другой адрес задаётся переменной
`BASE_URL` (например, `http://localhost:5173` в режиме разработки). Счётчики и блокировки
между испытаниями сбрасываются командой:

```bash
cd deploy && docker compose exec redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning FLUSHALL'
```

## Безопасность репозитория

Файлы `.env`, сертификаты `deploy/nginx/certs/`, `node_modules` и `dist` исключены
из Git (`.gitignore`) и из контекста сборки образов (`.dockerignore`). В репозитории
хранится только шаблон `deploy/.env.example`.
