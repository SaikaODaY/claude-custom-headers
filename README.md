# Claude Custom Headers — SillyTavern Extension

Добавляет возможность указывать произвольные HTTP-заголовки (User-Agent, anthropic-beta и любые другие) для Claude-подключения — аналог кнопки «Добавить заголовки запроса» из OpenAI-compatible.

## Установка

1. Скопируйте папку `claude-custom-headers` в директорию расширений SillyTavern:
   ```
   SillyTavern/public/extensions/third-party/claude-custom-headers/
   ```
2. Перезапустите SillyTavern.
3. В интерфейсе: **Extensions → Claude Custom Headers** — включите и добавьте заголовки.

## Как работает

| Часть | Что делает |
|---|---|
| `index.js` | Добавляет UI в панель расширений. Перехватывает `window.fetch` и прикрепляет ваши заголовки к телу запроса, идущего на бэкенд ST. |
| `server-plugin.js` | Загружается бэкендом ST. Читает заголовки из тела запроса и подставляет их в исходящий запрос к Anthropic API (включая User-Agent). |

## Возможности

- Добавление любого количества заголовков (имя + значение)
- Быстрое включение / отключение без удаления заголовков
- Все заголовки сохраняются в настройках ST

## User-Agent

Браузер не позволяет менять `User-Agent` через `fetch`, но `server-plugin.js` работает на стороне Node.js и может выставлять любые заголовки, в том числе `User-Agent`.

## Требования

- SillyTavern **1.11.0+** (с поддержкой server-plugin)
- Node.js 18+ (для `AsyncLocalStorage` и встроенного `fetch`)

## Совместимость

Расширение работает **только с Claude-подключением** в ST. Для OpenAI-compatible уже есть встроенная кнопка «Добавить заголовки запроса».
