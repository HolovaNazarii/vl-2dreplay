'use strict';
// Interface language. Texts are written in Ukrainian in the code; L() looks up the English one here.
// Loaded first. `{}` in a text is replaced by the second argument.

const EN = {
  // page
  'VRF Viewer — 2D реплеї VALORANT': 'VRF Viewer — 2D VALORANT replays',
  'Список реплеїв': 'Replay list',
  'Вибери реплей': 'Choose a replay',
  'Гравці, раунди, дуелі, здібності, карта вбивств і прогрес за всіма матчами': 'Players, rounds, duels, abilities, the kill map and progress over all matches',
  'Статистика': 'Statistics',
  'Ніки над гравцями (HP і зброя лишаються)': 'Names above players (HP and weapons stay)',
  'Ніки': 'Names',
  'Здібності на мапі': 'Abilities on the map',
  'Здібності': 'Abilities',
  'Як далеко діють здібності: розвідка, вибухи, зони, пастки': 'How far abilities reach: reveals, explosions, zones, traps',
  'Радіуси': 'Ranges',
  'радіус {} м': 'radius {} m',
  'лише те, що в полі зору': 'only what is in line of sight',
  'Постріли': 'Shots',
  'Постріли та завдана шкода': 'Shots and damage dealt',
  'Куди дивляться гравці': 'Where players are looking',
  'Огляд': 'Vision',
  'Сліди руху за останні 5 с': 'Movement trails of the last 5 s',
  'Шляхи': 'Trails',
  'Назви місць на мапі': 'Place names on the map',
  'Місця': 'Callouts',
  'Попередній раунд ( [ )': 'Previous round ( [ )',
  'Пуск / пауза (пробіл), ← → — на 5 с': 'Play / pause (space), ← → to jump 5 s',
  'Наступний раунд ( ] )': 'Next round ( ] )',
  'Швидкість': 'Speed',
  'Закрити': 'Close',
  'Перетягни сюди файл з папки': 'Drop a file from the folder',
  'або натисни, щоб вибрати': 'here, or click to choose one',

  // replay list and loading
  'valorant-api.com недоступний — мапа без підкладки': 'valorant-api.com is unavailable: no map image',
  'Координати мапи невідомі — показую без підкладки': 'Unknown map coordinates: no map image',
  'Реплеїв: {}': 'Replays: {}',
  'готую ще {}': '{} more to prepare',
  'Готую реплеї… Перший з\'явиться за кілька секунд.': 'Preparing replays… The first one will appear in a few seconds.',
  'Реплеїв не знайдено. Завантаж матч у VALORANT (Кар\'єра → матч → завантажити реплей) і запусти програму ще раз.':
    'No replays found. Download a match in VALORANT (Career → match → download replay) and start the program again.',
  'Список реплеїв ще не створено. Запусти <code>vrf.cmd</code> у папці інструмента.':
    'The replay list does not exist yet. Run <code>vrf.cmd</code> in the tool folder.',
  'Не вдалося завантажити {}': 'Could not load {}',
  'Це не схоже на файл з папки data: {}': 'This does not look like a file from the data folder: {}',

  // map
  'душа': 'soul',
  'куля для підбору': 'orb to pick up',
  'зірка': 'star',
  'секція стіни': 'wall section',
  'здібність': 'ability',
  'ще {} с': '{} s left',
  'знешкоджено': 'defused',
  'вибухнув': 'exploded',
  'після смерті': 'after death',
  'астральна форма': 'astral form',
  'ти': 'you',
  'обмежений зір': 'nearsighted',
  'засліплений': 'blinded',
  'немає даних': 'no data',

  // clock, rounds and seek bar
  'Спайк': 'Spike',
  'Спайк знешкоджено': 'Spike defused',
  'Спайк вибухнув': 'Spike exploded',
  'Спайк встановлено': 'Spike planted',
  'Закупівля': 'Buy phase',
  'Старт': 'Start',
  'До початку закупівлі': 'To the start of the buy phase',
  'До початку раунду': 'To the start of the round',
  'Кінець раунду': 'Round over',
  'Раунд {}': 'Round {}',
  'Зміна сторін': 'Sides switch',
  'усіх убито': 'team eliminated',
  'спайк знешкоджено': 'spike defused',
  'спайк вибухнув': 'spike exploded',
  'час вийшов': 'time ran out',

  // team panels and kill feed
  'Моя команда': 'My team',
  'Суперники': 'Opponents',
  'Сині': 'Blue',
  'Помаранчеві': 'Orange',
  'Атака': 'Attack',
  'Захист': 'Defense',
  'Несе спайк': 'Carries the spike',
  'Щит': 'Shield',
  'щит': 'shield',
  'Вписати нік': 'Enter a name',
  'Нік гравця ({}). Запам\'ятається для всіх реплеїв:': 'Player name ({}). Remembered for all replays:',
  'Клікни, щоб позначити «це я»': 'Click to mark this player as you',
  'кількість невідома': 'amount unknown',
  'Обмежений зір': 'Nearsighted',
  'Засліплений': 'Blinded',
  'у голову': 'headshot',
  'перейти до моменту': 'jump to this moment',

  // scoreboard
  'Ранг': 'Rank',
  'Середні бойові очки за раунд': 'Average combat score per round',
  'Вбивства': 'Kills',
  'Смерті': 'Deaths',
  'Асисти': 'Assists',
  'Вбивства мінус смерті': 'Kills minus deaths',
  'Вбивства на одну смерть': 'Kills per death',
  'Завдана шкода мінус отримана, за раунд': 'Damage dealt minus damage taken, per round',
  'Середня шкода за раунд': 'Average damage per round',
  'Влучання в голову': 'Headshots',
  'Раунди з убивством, асистом, виживанням або розміном': 'Rounds with a kill, assist, survival or trade',
  'Перше вбивство раунду': 'First kill of the round',
  'Перша смерть раунду': 'First death of the round',
  'Раунди з 3 і більше вбивствами': 'Rounds with 3 or more kills',
  'У цьому реплеї немає статистики.': 'This replay has no statistics.',
  'Програма ще перераховує матчі. Таблиця з\'явиться тут сама.': 'The program is still updating your matches. The table will appear here by itself.',
  'Цей матч оброблено старою версією. Запусти програму ще раз: вона перерахує його, якщо файл .vrf ще є на ПК.':
    'This match was processed by an older version. Start the program again: it will update the match if its .vrf file is still on this PC.',
  'Цей матч оброблено старою версією. Вибери його файл .vrf ще раз, і таблиця з\'явиться.':
    'This match was processed by an older version. Choose its .vrf file again and the table will appear.',

  // camera, economy and round facts
  'Стежити камерою': 'Follow with the camera',
  'Відпустити камеру (Esc)': 'Release the camera (Esc)',
  'Камера: {}': 'Camera: {}',
  'пістолети': 'pistols',
  'еко': 'eco',
  'форс': 'force',
  'повна': 'full buy',
  'Зброя та щити: {}': 'Weapons and shields: {}',
  'Залишок грошей: {}': 'Money left: {}',
  'Клатч 1 на {}:': 'Clutch 1v{}:',
  'Вбивств — {}:': '{} kills:',
  'Перше вбивство:': 'First kill:',

  // tabs of the statistics window
  'Гравці': 'Players',
  'Раунди': 'Rounds',
  'Дуелі': 'Duels',
  'Карта': 'Map',
  'Натисни на раунд, щоб відкрити його. Числа — вартість зброї та щитів команди на старті.':
    'Click a round to open it. The numbers are the value of the team\'s weapons and shields at the start.',
  'Рахунок': 'Score',
  'Переміг': 'Winner',
  'Перше вбивство': 'First kill',
  'Особливе': 'Highlights',
  'Скільки разів гравець зліва вбив гравця згори і скільки разів загинув від нього.':
    'How many times the player on the left killed the player above, and was killed by them.',
  'Разом': 'Total',
  'За раунд': 'Per round',
  'Скільки здібностей гравець використовує в середньому за раунд': 'Abilities the player uses per round on average',
  'Встановлення спайка': 'Spike plants',
  'Усі гравці': 'All players',
  'Обидві сторони': 'Both sides',
  'Цей матч': 'This match',
  'Усі матчі на цій мапі': 'All matches on this map',
  'Подій: {}': 'Events: {}',
  'натисни на точку, щоб побачити момент': 'click a point to see the moment',
  'Читаю матчі: {}': 'Reading matches: {}',
  // progress
  'Прогрес': 'Progress',
  'Немає матчів зі статистикою.': 'No matches with statistics.',
  'Матчі': 'Matches',
  'виграно {}': '{} won',
  '{} за останні 10': '{} in the last 10',
  '{} за матчами': '{} by match',
  'Повна точка — перемога, порожня — поразка або нічия. Натисни, щоб відкрити матч.': 'Full dot = won, hollow = lost or drawn. Click to open the match.',
  'середнє {}': 'average {}',
  'Агенти': 'Agents',
  'Мапи': 'Maps',
  'Мапа': 'Map',
  'Перемоги': 'Wins',
  'Найкращі моменти': 'Best moments',
  'Клатч 1 на {}': 'Clutch 1v{}',
  'Ейс': 'Ace',
  '{} вбивства за раунд': '{} kills in a round',
  'Усі матчі': 'All matches',
  'виявлений: {}': 'revealed: {}',
  'здібності вимкнено: {}': 'suppressed: {}',
  // clips, drawing, keys
  'Клавіші': 'Keys',
  'Клавіші та миша': 'Keys and mouse',
  'Стерти малюнок ✕': 'Clear drawing ✕',
  'Стерти малюнок (C)': 'Clear drawing (C)',
  'Стерти малюнок': 'Clear the drawing',
  'Записати кліп у відеофайл (V)': 'Record a clip to a video file (V)',
  'Цей браузер не вміє записувати відео.': 'This browser cannot record video.',
  'Не вдалося почати запис: {}': 'Recording could not start: {}',
  'раунд': 'round',
  'Пауза або відтворення': 'Pause or play',
  'На 5 секунд назад або вперед, із Shift — на 1': 'Back or forward 5 seconds, with Shift 1 second',
  'Попередній або наступний раунд': 'Previous or next round',
  'Стежити камерою за гравцем': 'Follow a player with the camera',
  'Стежити за собою': 'Follow yourself',
  'Відпустити камеру': 'Release the camera',
  'Показати всю мапу': 'Show the whole map',
  'Почати або закінчити запис кліпу': 'Start or stop recording a clip',
  'Ця підказка': 'This list',
  'ЛКМ': 'Left button',
  'ПКМ': 'Right button',
  'Коліщатко': 'Wheel',
  'Рухати мапу; клік по гравцю — стежити за ним': 'Move the map; click a player to follow them',
  'Малювати на мапі': 'Draw on the map',
  'Наблизити або віддалити': 'Zoom in or out',
  'не вдалося прочитати матчів: {}': 'matches that could not be read: {}',

  // website
  'Додати реплеї: перетягни сюди файли .vrf або натисни': 'Add replays: drop .vrf files here or click',
  '2D-перегляд реплеїв VALORANT': '2D viewer for VALORANT replays',
  'Перетягни сюди файл реплею <b>.vrf</b> або вибери його. Файл нікуди не завантажується, все відбувається у твоєму браузері.':
    'Drop a <b>.vrf</b> replay file here or choose one. The file is not uploaded anywhere: everything happens in your browser.',
  'Вибрати реплей': 'Choose a replay',
  'Реплеї лежать тут, встав цей шлях у вікно вибору файлу:': 'Replays are stored here. Paste this path into the file window:',
  'Копіювати': 'Copy',
  'Скопійовано': 'Copied',
  'Програма для Windows': 'The Windows program',
  'знаходить реплеї та ніки сама.': 'finds replays and player names by itself.',
  'Шукати ніки гравців автоматично? Для цього ID гравців із реплею надсилатимуться сторонньому сервісу HenrikDev. Сам реплей нікуди не надсилається.':
    'Look up player names automatically? This sends the player IDs from the replay to HenrikDev, a third-party service. The replay itself is not sent anywhere.',
  'не вдалося запустити обробку': 'could not start processing',
  'Не вдалося обробити {}': 'Could not process {}',
  'Браузер не зберіг реплей (мало місця або приватне вікно), після оновлення сторінки його треба вибрати знову.':
    'The browser did not save the replay (low space or a private window). Choose it again after reloading the page.',
  'Обробляю {}': 'Processing {}',
  '{} с': '{} s',
  'у черзі {}': '{} in the queue',
  '{} — це не реплей.': '{} is not a replay.',
};

// The chosen language, otherwise Ukrainian for anyone whose browser lists it.
let lang = null;
try { lang = localStorage.getItem('vrf.lang'); } catch { /* storage unavailable */ }
lang ??= navigator.languages.some((l) => /^uk\b/i.test(l)) ? 'uk' : 'en';

function L(text, value) {
  const out = lang === 'en' ? EN[text] ?? text : text;
  return value === undefined ? out : out.replace('{}', () => value);
}

// ---------- texts written in index.html ----------
const pageTexts = [];   // { get, set, uk, shown }
{
  const add = (get, set) => { const uk = get().trim(); if (EN[uk]) pageTexts.push({ get, set, uk, shown: uk }); };
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    add(() => node.nodeValue, (from, to) => { node.nodeValue = node.nodeValue.replace(from, () => to); });
  }
  for (const el of document.querySelectorAll('[title]')) add(() => el.title, (from, to) => { el.title = to; });
}

function translatePage() {
  document.documentElement.lang = lang;
  for (const x of pageTexts) {
    if (x.get().trim() !== x.shown) continue;   // replaced by something else since, e.g. the match title
    const to = L(x.uk);
    x.set(x.shown, to);
    x.shown = to;
  }
  document.getElementById('langBtn').textContent = lang === 'en' ? 'Українська' : 'English';
}

document.getElementById('langBtn').onclick = () => {
  lang = lang === 'en' ? 'uk' : 'en';
  try { localStorage.setItem('vrf.lang', lang); } catch { /* storage unavailable */ }
  translatePage();
  window.dispatchEvent(new Event('langchange'));
};
translatePage();
