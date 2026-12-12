# GBlock — редизайн сайта частного клуба

Минималистичный редизайн [gblock.club](https://gblock.club): тёмный неоморфизм, матовые стеклянные блоки, золото и sage-акценты, спокойные анимации и полноценная двуязычность EN/RU.

**Демо на GitHub Pages:** https://pzhura1-bot.github.io/gblock/

## Что внутри

- 8 страниц: главная, проекты, скоринг, FAQ, амбассадоры, правовой центр, вход, 404.
- Переключение языка EN/RU без перезагрузки; выбор сохраняется в `localStorage`, поддерживается `?lang=ru` и `?lang=en`.
- Интерактив: табы, авто-ротация блока «Inside GBlock», аккордеоны и фильтры FAQ, фильтры проектов, карточка проекта в `<dialog>`, лаборатория скоринга, режимы публикации, cookie-баннер.
- Адаптив от 320 px, мобильное меню, `prefers-reduced-motion`, печатная версия правовых документов.
- PWA-манифест, SVG/PNG-иконки, Open Graph-обложка, `robots.txt`, `sitemap.xml`.
- Опциональный backend на Python stdlib: приём заявок, статистика, админ-выгрузка. На GitHub Pages сайт работает как статика, а форма честно переходит в demo-режим и сохраняет заявку в браузере.

## Стек

- HTML5, CSS3 (custom properties, grid, container queries не требуются), vanilla JS.
- Python 3.14 только для сборки и опционального API. Сторонних Python-пакетов нет.
- Шрифты Manrope и Playfair Display подключены через Google Fonts; при недоступности срабатывает системный fallback.

## Структура

```text
GBlock/
├── index.html … 404.html      # собранные страницы (результат build.py)
├── assets/
│   ├── css/styles.css         # склейка слоёв из src/css
│   ├── js/app.js              # UI-логика
│   ├── js/boot.js             # ранняя установка языка
│   ├── js/data.js             # 8 вымышленных демо-проектов
│   ├── js/legal-data.js       # 10 двуязычных правовых резюме
│   ├── js/i18n.js             # генерируется из src/lang
│   └── img/                   # логотип, иконки, OG-обложка
├── backend/server.py          # статика + JSON API
├── src/
│   ├── layout.html            # каркас и meta
│   ├── pages/                 # исходники страниц
│   ├── partials/              # header, footer, sprite
│   ├── css/                   # 6 слоёв стилей
│   └── lang/                  # ru.json, en.json
├── scripts/make_assets.py     # генерация PNG/OG через Pillow
├── tests/                     # 14 автотестов
├── build.py                   # сборка HTML, CSS и i18n
├── QA.md                      # чек-лист и результаты проверок
├── manifest.webmanifest
├── robots.txt
├── sitemap.xml
└── .nojekyll
```

## Локальный запуск

```bash
cd GBlock
python3 build.py
python3 backend/server.py --port 8000
```

Откройте http://127.0.0.1:8000/ — статика и API будут на одном origin.

Только статика (без API):

```bash
python3 -m http.server 8000
```

В этом режиме `POST /api/leads` вернёт 404, и форма покажет «Demo mode» с сохранением в `localStorage`.

## Сборка

```bash
python3 build.py          # страницы + assets/css/styles.css + assets/js/i18n.js
python3 build.py --quiet  # без подробного вывода
```

Правьте файлы в `src/`, а не собранные HTML в корне: они перезаписываются. CSS-слои склеиваются в порядке `01-base` → `06-responsive`. Ключи `data-i18n` берутся из `src/lang/ru.json`; английские значения по умолчанию уже находятся в HTML, а `en.json` хранит meta и динамические строки.

## Backend API

```bash
python3 backend/server.py --host 127.0.0.1 --port 8000
```

| Метод | Путь | Назначение |
| --- | --- | --- |
| `GET` | `/api/health` | статус сервиса |
| `POST` | `/api/leads` | заявка: `email`, `consent`, опционально `locale`, `source`, `page` |
| `GET` | `/api/stats` | агрегированные счётчики без персональных данных |
| `GET` | `/api/leads` | админ-выгрузка, нужен `Authorization: Bearer <GB_ADMIN_TOKEN>` |

Пример:

```bash
curl -X POST http://127.0.0.1:8000/api/leads \
  -H 'Content-Type: application/json' \
  -d '{"email":"founder@example.com","consent":true,"locale":"ru","source":"scoring"}'
```

Переменные окружения:

- `HOST`, `PORT` — адрес и порт (по умолчанию `127.0.0.1:8000`).
- `GB_ADMIN_TOKEN` — если не задан, админ-эндпоинт отвечает 404.
- `GB_DATA_DIR` — каталог данных, по умолчанию `backend/data/`; удобно для тестов и деплоя.

Заявки пишутся в `backend/data/leads.jsonl` (в репозиторий не попадают). Сервер ограничивает размер тела, валидирует email и consent, применяет rate limit (10 попыток за 10 минут с одного IP), не отдаёт `src/`, `backend/`, `tests/` и служебные файлы. Персональные данные не попадают в `/api/stats`.

## Тесты и QA

```bash
python3 -m unittest discover -s tests -v
```

14 тестов: HTTP API на изолированном временном каталоге и статическая проверка ссылок, якорей, переводов, метаданных, манифеста, sitemap и отсутствия токенов в репозитории.

Lighthouse на шести страницах (главная, скоринг, проекты, FAQ, амбассадоры, правовой центр): **Accessibility 100, Best Practices 100, SEO 100**. Подробная матрица — в [QA.md](QA.md).

## Деплой

GitHub Pages публикует только статику из ветки `main` (корень репозитория), файл `.nojekyll` уже добавлен. Backend на Pages не работает; для живых заявок разместите `backend/server.py` на VPS рядом с тем же доменом (reverse proxy на `/api/`) или настройте отдельный API-origin.

Canonical, `og:url` и обложки для соцсетей строятся из `SITE_URL` в `build.py`. При переезде на собственный домен измените `SITE_URL`, URL в `sitemap.xml` и `robots.txt`, затем пересоберите сайт.

## Ограничения демо

- Проекты, оценки и кейсы — вымышленные, помечены в интерфейсе и коде.
- Правовые документы — сокращённые двуязычные резюме, а не юридическая редакция.
- Вход по magic-link, платежи, KYC и реальный скоринг не подключены.
- GitHub Pages-версия не отправляет заявки на сервер: используется локальный demo-режим.
