# VRF Viewer

**English:** 2D viewer for VALORANT replays (`.vrf`). Open the [website](https://holovanazarii.github.io/vl-2dreplay/) and choose a replay,
or download the [Windows program](../../releases/latest), which finds replays by itself. The interface is available in English and Ukrainian.

2D-переглядач реплеїв VALORANT для Windows. Бере реплеї, які вже завантажила гра, і показує їх на мапі згори.

![Вигляд програми](docs/screenshot.png)

## У браузері

**https://holovanazarii.github.io/vl-2dreplay/** — відкрий сайт і вибери файл `.vrf`. Реплей обробляється у твоєму браузері й нікуди
не завантажується. Сайт може знайти ніки гравців, якщо дозволити. Також можна перетягнути на нього ніки, знайдені програмою для Windows:
`%LOCALAPPDATA%\VrfViewer\data\names.js`.

## Програма для Windows

Сама знаходить реплеї та ніки й обробляє їх швидше.

1. Завантаж `VrfViewer.exe` зі сторінки [Releases](../../releases/latest).
2. Запусти його. Встановлювати нічого не треба.

Реплеї мають бути завантажені у VALORANT: **Кар'єра → матч → завантажити реплей**. Обробка одного займає близько 5 секунд.

Windows може показати попередження SmartScreen, бо програма не має платного цифрового підпису: **Докладніше → Виконати в будь-якому разі**.

## Що видно

- гравці, їхній HP, щит, зброя, гроші та здібності, що лишилися;
- хто засліплений і скільки ще триватимуть смоки;
- здібності, гранати в польоті, постріли, вбивства, спайк;
- закупівля, старт раунду та вбивства на шкалі часу;
- таблиця статистики матчу: ACS, K/D/A, ADR, HS%, KAST та інше.

## Керування

| Дія | Клавіша / жест |
| --- | --- |
| Пуск / пауза | Пробіл |
| −5 / +5 секунд (Shift — по 1 с) | ← / → |
| Попередній / наступний раунд | `[` / `]` |
| Масштаб і переміщення мапи | Колесо миші, перетягування |
| Скинути вигляд | Подвійний клік або `R` |
| Позначити себе | Клік на гравця в панелі |
| Перейти до вбивства | Клік у стрічці вбивств |

## Дані та приватність

- Усе зберігається на твоєму комп'ютері в `%LOCALAPPDATA%\VrfViewer`. Щоб видалити програму, видали цю папку та exe.
- Назви й картинки мап, агентів і зброї завантажуються з [valorant-api.com](https://valorant-api.com).
- У реплеях немає ніків, лише ID акаунтів. Якщо дозволити під час першого запуску, програма запитає ніки у Riot Client
  на цьому ж комп'ютері. Це неофіційна функція клієнта. Щоб змінити відповідь, видали `%LOCALAPPDATA%\VrfViewer\nicknames.txt`.
- Сайт теж може шукати ніки, якщо дозволити: тоді ID гравців із реплею надсилаються через сервер на Cloudflare
  до стороннього [HenrikDev API](https://github.com/Henrik-3/unofficial-valorant-api). Сам реплей нікуди не надсилається.

## Обмеження

Підтримуються версії гри 11.06–13.11. Після нового патча формат реплеїв може змінитися, тоді потрібна нова версія програми.
Радіуси зон здібностей приблизні.

## Збірка з коду

Потрібен [.NET 10 SDK](https://dotnet.microsoft.com/download).

```powershell
git clone --recurse-submodules https://github.com/HolovaNazarii/vl-2dreplay.git
```

Далі запусти `publish.cmd`: готова програма з'явиться в `dist\VrfViewer.exe`. Для розробки зручніший `vrf.cmd`: він конвертує
реплеї в `data\` і відкриває `viewer\index.html` прямо з коду.

- `parser/` — [ValorantReplayParser](https://github.com/michel-giehl/ValorantReplayParser), читає файли `.vrf`;
- `converter/` — програма на C#: перетворює реплеї на дані для перегляду;
- `viewer/` — сторінка перегляду (HTML, CSS, JavaScript без збірки);
- `web/` — сайт: той самий конвертер, скомпільований у WebAssembly. GitHub оновлює його після кожної зміни в `main`;
- `web/names/` — необов'язковий сервер для Cloudflare Workers, через який сайт може шукати ніки в HenrikDev API.

Новий випуск: надішли тег `v1.0.0`, і GitHub сам збере exe та додасть його в Releases.

## Ліцензії

Код VRF Viewer — під ліцензією [MIT](LICENSE). Ліцензії сторонніх частин — у [viewer/licenses.txt](viewer/licenses.txt).

VRF Viewer не пов'язаний із Riot Games і не схвалений нею. VALORANT і Riot Games — торговельні марки Riot Games, Inc.
