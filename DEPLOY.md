# ANALBOT — развёртывание на сервере

Дата установки: 2026-12-02 (обновлено: переход на реальные данные трёх бирж)
Сервер: `root@78.17.66.215` (Ubuntu 22.04, hostname `192600.com`, SSH-порт 22)

## Доступ

- Приложение: http://78.17.66.215:8080/
- Страница дивергенций: http://78.17.66.215:8080/divergences
- Проверка живости: http://78.17.66.215:8080/health
- Ссылка на конкретный рынок: `/?exchange=gate&symbol=ETH&tf=4h`
  (`exchange`: binance | bybit | gate, `symbol`: BTC/ETH/SOL/…, `tf`: 1m|5m|15m|1h|4h|1d)

Порт **8080** был свободен на момент установки (заняты: 22, 80, 443, 2222, 8000, 8015, 8001, 8008, 8010, 8108, 5432).

## Что развёрнуто

| Компонент | Путь |
|---|---|
| Исходники проекта | `/opt/analbot-terminal` |
| Production-сборка (Vite) | `/opt/analbot-terminal/dist` |
| Node-сервер статики (ESM) | `/opt/analbot-terminal/server.js` |
| systemd unit | `/etc/systemd/system/analbot-terminal.service` |
| Системный пользователь | `analbot` (без домашней папки, nologin) |

Приложение — одностраничный React/Vite-фронтенд. `server.js` отдаёт `dist`, поддерживает
SPA-fallback (клиентские маршруты вроде `/divergences`), кэширование `/assets` на год,
`no-cache` для `index.html`, эндпоинт `/health` и защиту от path traversal.

## Источники данных

Данные идут напрямую из браузера — бэкенд не нужен, CORS у всех трёх бирж открыт.

| Биржа | REST | WebSocket |
|---|---|---|
| Binance | `fapi.binance.com` (фьючерсы) | `fstream.binance.com` |
| Bybit | `api.bybit.com` (category=linear) | `stream.bybit.com/v5/public/linear` |
| Gate | `api.gateio.ws/api/v4/futures/usdt` | `fx-ws.gateio.ws/v4/ws/usdt` |

Данные — USDT-перпетуалы. Список контрактов грузится с биржи (Binance 522, Bybit 882, Gate 1049),
сканер после запуска идёт непрерывными проходами по всем контрактам, пока его не остановить.

300 свечей на таймфрейм по REST, дальше живые обновления по WebSocket.
Если сокет не поднялся — резервный опрос REST каждые 10 секунд. Тикеры 24h обновляются каждые 15 секунд.

## Управление

```bash
systemctl status analbot-terminal     # состояние
systemctl restart analbot-terminal    # перезапуск
systemctl stop analbot-terminal       # остановка
systemctl start analbot-terminal      # запуск
journalctl -u analbot-terminal -f     # логи в реальном времени
```

Сервис включён в автозагрузку (`systemctl is-enabled` → `enabled`), `Restart=always`
с задержкой 3 с (перезапуск после падения проверен).

## Смена порта

```bash
systemctl edit analbot-terminal       # добавить:
# [Service]
# Environment=PORT=8090
systemctl daemon-reload && systemctl restart analbot-terminal
```

Порт задаётся в `Environment=PORT=` в unit-файле. При смене порта открывать его отдельно не нужно —
ufw на сервере выключен (iptables без блокирующих правил для входящих).

## Обновление проекта

```bash
cd /opt/analbot-terminal
# заменить исходники (src/, package.json и т.д.)
npm ci
npm run build
systemctl restart analbot-terminal
```

Если менялся `src/` — старые файлы лучше удалять (`rm -rf src` перед распаковкой),
иначе удалённые модули остаются на диске и ломают `tsc`.

## Особенности окружения

- Node.js 22.23.5, npm 10.9.9.
- `package.json` содержит `"type": "module"`, поэтому `server.js` написан в ESM-синтаксисе.
- Сборка: `tsc -b && vite build`; проходит без ошибок.
- Браузерные запросы к биржам проверены с сервера и с локальной машины: REST 200 и WS-поток работают
  для Binance, Bybit и Gate.
- Приложение не требует API-ключей: используются только публичные рыночные эндпоинты.
