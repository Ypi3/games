'use strict';

// Kaikki pelin tiedot ovat yhdessä localStorage-avaimessa. Avain alkaa pelin
// nimellä, koska muut saman osoitteen pelit käyttävät samaa tallennustilaa.
const STORAGE_KEY = 'sanat.tila';
const DIRECTIONS = ['en-fi', 'fi-en'];

// Sanan tilasto on taulukko, jotta tallennus pysyy pienenä.
const CORRECT = 0, WRONG = 1, SKIPPED = 2, STREAK = 3, LISTED = 4;
const EMPTY_STAT = [0, 0, 0, 0, 0];

const MODES = {
    choice: 'Valinta', cards: 'Kortit', typing: 'Kirjoitus', tiles: 'Laatat', pairs: 'Parit'
};

// Teeman värit: tausta, teksti, pääväri, sen teksti, korostus, sen teksti, toissijainen pinta
const THEMES = {
    'Paperi': ['#ffffff', '#17181a', '#f0efeb', '#17181a', '#17181a', '#ffffff', '#e3e1da'],
    'Harmaa': ['#5c6066', '#ffffff', '#ffffff', '#1c1e21', '#1c1e21', '#ffffff', '#474a50'],
    'Tumma': ['#17181a', '#f1f1ef', '#3d4047', '#ffffff', '#f1f1ef', '#17181a', '#26282c'],
    'Syvämeri': ['#0a3568', '#ffffff', '#ffffff', '#0b2a50', '#ffc933', '#0b2a50', '#062547'],
    'Meri': ['#0069d9', '#ffffff', '#ffffff', '#12385f', '#ffc933', '#12385f', '#0053ad'],
    'Laivasto': ['#ffffff', '#14284b', '#e9eef6', '#14284b', '#1d3a68', '#ffffff', '#d6deea'],
    'Viini': ['#7a2138', '#ffffff', '#fffaf0', '#3a1019', '#e0b45c', '#3a1019', '#561425'],
    'Turkoosi': ['#17707a', '#ffffff', '#f7e3b5', '#3d2c0c', '#ffae1a', '#3d2c0c', '#0f535b'],
    'Metsä': ['#1f4d3a', '#ffffff', '#f3f0df', '#1c3327', '#f08a4b', '#2b1505', '#153729'],
    'Roosa': ['#ffd3dc', '#2a0f3d', '#ffffff', '#2a0f3d', '#c21036', '#ffffff', '#f8b6c4'],
    'Aurinko': ['#ffd338', '#231c07', '#ffffff', '#231c07', '#231c07', '#ffffff', '#f0bb14'],
    'Hiekka': ['#f6ecd9', '#2b1d10', '#0f5c63', '#ffffff', '#d9481c', '#ffffff', '#e8d9bd']
};

const $ = id => document.getElementById(id);

// ---------- Sanat ----------

// Vertailua varten: isot kirjaimet, viivat ja välimerkit eivät vaikuta
function normalize(text) {
    return text.toLowerCase().normalize('NFC')
        .replace(/[.,!?]/g, '').replace(/-/g, ' ')
        .replace(/\s+/g, ' ').trim();
}

const words = LEVELS.flatMap(level => level.words.trim().split('\n').map(line => {
    const [en, fi] = line.trim().split('=');
    // Sulkeissa olevat harvinaisemmat suomennokset hyväksytään, mutta niitä ei näytetä
    const all = fi.split('|');
    return { en, fi: all.map(text => text.replace(/^\((.*)\)$/, '$1')), shown: all.filter(text => !text.startsWith('(')), level: level.id };
}));

const wordsByFinnish = new Map();
words.forEach(word => word.fi.forEach(fi => {
    const key = normalize(fi);
    if (!wordsByFinnish.has(key)) wordsByFinnish.set(key, []);
    wordsByFinnish.get(key).push(word);
}));

const sharingFinnish = fi => wordsByFinnish.get(normalize(fi)) || [];

function questionText(word, direction) {
    return direction === 'en-fi' ? word.en : word.fi[0];
}

// Kaikki oikeat vastaukset, kysytty sana ensin
function acceptedAnswers(word, direction) {
    if (direction === 'en-fi') return word.fi;
    return [word.en, ...sharingFinnish(word.fi[0]).filter(other => other !== word).map(other => other.en)];
}

// Pelaajalle näytettävät vastaukset: tavallisimmat merkitykset, eikä kysyttyä sanaa vaikeampia sanoja
function shownAnswers(word, direction) {
    if (direction === 'en-fi') return word.shown;
    return [word.en, ...sharingFinnish(word.fi[0]).filter(other => other !== word && other.level <= word.level).map(other => other.en)];
}

function isCorrect(answer, accepted, direction) {
    const forms = [normalize(answer)];
    if (direction === 'fi-en') forms.push(forms[0].replace(/^(to|a|an|the) /, ''));
    return accepted.some(item => forms.includes(normalize(item)));
}

// ---------- Tallennus ----------

function defaultState() {
    return {
        version: 2,
        settings: { level: '1', direction: 'en-fi', pool: 'all', mode: 'choice', options: 10, streak: 3,
            colors: 'default', own: ['#ffffff', '#e9eef6', '#1d3a68'] },
        words: { 'en-fi': {}, 'fi-en': {} },
        // Vanhan version pisteet, joista ei tiedetä mihin sanaan ne kuuluvat
        base: { 'en-fi': [0, 0, 0], 'fi-en': [0, 0, 0] }
    };
}

function clamp(value, min, max, fallback) {
    const number = parseInt(value, 10);
    return Number.isNaN(number) ? fallback : Math.min(Math.max(number, min), max);
}

// Palauttaa kelvollisen tilan tai null, jos data ei ole tämän pelin dataa
function validateState(data) {
    const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
    const isCounts = (value, length) => Array.isArray(value) && value.length === length
        && value.every(n => Number.isInteger(n) && n >= 0);
    if (!isObject(data) || data.version !== 2 || !isObject(data.words) || !isObject(data.base)) return null;

    const state = defaultState();
    for (const direction of DIRECTIONS) {
        if (!isObject(data.words[direction]) || !isCounts(data.base[direction], 3)) return null;
        if (!Object.values(data.words[direction]).every(stat => isCounts(stat, 5))) return null;
        state.words[direction] = data.words[direction];
        state.base[direction] = data.base[direction];
    }
    const saved = isObject(data.settings) ? data.settings : {};
    const pick = (key, allowed) => {
        if (allowed.includes(saved[key])) state.settings[key] = saved[key];
    };
    pick('level', ['all', ...LEVELS.map(level => level.id)]);
    pick('direction', DIRECTIONS);
    pick('pool', ['all', 'wrong']);
    // Edellisessä versiossa oli vain vastaustapa (input)
    if (saved.input === 'typing' && !saved.mode) saved.mode = 'typing';
    pick('mode', Object.keys(MODES));
    pick('colors', ['default', 'own', ...Object.keys(THEMES)]);
    if (Array.isArray(saved.own) && saved.own.length === 3 && saved.own.every(c => /^#[0-9a-f]{6}$/i.test(c))) {
        state.settings.own = saved.own;
    }
    state.settings.options = clamp(saved.options, 2, 50, 10);
    state.settings.streak = clamp(saved.streak, 1, 20, 3);
    return state;
}

function readJson(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch (e) {
        return null;
    }
}

// Vanhan version avaimet. "Finnish"-laskurit tarkoittivat kysymystä englanniksi
// ja vastausta suomeksi.
const LEGACY_SUFFIX = { 'en-fi': 'Finnish', 'fi-en': 'English' };
const LEGACY_KEYS = ['gameWords', 'wordProgress', 'isfinnishtoenglish', 'countOfAnswers',
    ...Object.values(LEGACY_SUFFIX).flatMap(s => ['correctAnswers' + s, 'wrongAnswers' + s, 'skippedAnswers' + s])];

function migrateLegacy() {
    const state = defaultState();
    let progress = readJson('wordProgress');
    if (!progress) {
        progress = {};
        const oldWords = readJson('gameWords');
        if (Array.isArray(oldWords)) {
            oldWords.forEach(w => progress[w.question] = [w.countFinnish || 0, w.countEnglish || 0]);
        }
    }
    DIRECTIONS.forEach((direction, index) => {
        const total = name => clamp(localStorage.getItem(name + LEGACY_SUFFIX[direction]), 0, Infinity, 0);
        let assigned = 0;
        Object.entries(progress).forEach(([en, counts]) => {
            if (counts[index] > 0) {
                state.words[direction][en] = [counts[index], 0, 0, 0, 0];
                assigned += counts[index];
            }
        });
        state.base[direction] = [
            Math.max(0, total('correctAnswers') - assigned), total('wrongAnswers'), total('skippedAnswers')
        ];
    });
    if (localStorage.getItem('isfinnishtoenglish') === 'false') state.settings.direction = 'fi-en';
    state.settings.options = clamp(localStorage.getItem('countOfAnswers'), 2, 50, 10);
    return state;
}

function loadState() {
    const saved = validateState(readJson(STORAGE_KEY));
    if (saved) return saved;
    const state = migrateLegacy();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    // Vanhat avaimet poistetaan vasta, kun uusi tallennus on onnistunut
    LEGACY_KEYS.forEach(key => localStorage.removeItem(key));
    return state;
}

let state = loadState();
const settings = () => state.settings;

function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function statOf(word, direction = settings().direction) {
    return state.words[direction][word.en] || EMPTY_STAT;
}

function editStat(word, direction) {
    const stats = state.words[direction];
    if (!stats[word.en]) stats[word.en] = [...EMPTY_STAT];
    return stats[word.en];
}

// ---------- Sanojen valinta ----------

let current = null;   // yhden sanan kierros: { word, direction, accepted, answered }
let recent = [];      // viimeksi kysytyt, jotta sama sana ei toistu heti

function levelWords() {
    const level = settings().level;
    return level === 'all' ? words : words.filter(word => word.level === level);
}

const wrongWords = () => levelWords().filter(word => statOf(word)[LISTED]);
const playWords = () => settings().pool === 'wrong' ? wrongWords() : levelWords();

const randomItem = items => items[Math.floor(Math.random() * items.length)];

function shuffled(items) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function pickWord(pool = playWords()) {
    if (!pool.length) return null;
    const avoid = recent.slice(-Math.min(5, pool.length - 1));
    if (pool.length > 1) pool = pool.filter(word => !avoid.includes(word));
    if (settings().pool === 'all') {
        // Vähiten kertoja osatut ensin
        const fewest = Math.min(...pool.map(word => statOf(word)[CORRECT]));
        pool = pool.filter(word => statOf(word)[CORRECT] === fewest);
    }
    const word = randomItem(pool);
    recent = [...recent, word].slice(-5);
    return word;
}

// Sanat, jotka kelpaisivat vastaukseksi tai ovat liian lähellä sitä
function similarWords(word, direction) {
    const correctWords = direction === 'en-fi' ? [word] : [word, ...sharingFinnish(word.fi[0])];
    return new Set(correctWords.flatMap(w => w.fi.flatMap(sharingFinnish)));
}

// Vaihtoehdot, joista tasan yksi on oikein
function buildOptions(word, direction, accepted) {
    const tooClose = similarWords(word, direction);

    // Alkeissa ja helpossa oikea vastaus on aina tavallisin suomennos, vaikeammilla tasoilla välillä jokin muu
    const proper = shownAnswers(word, direction).filter(answer => !answer.startsWith('-'));
    const options = [word.level > '2' && Math.random() < 0.3 && proper.length ? randomItem(proper) : accepted[0]];
    const used = new Set(options.map(normalize));

    for (const candidate of [...shuffled(levelWords()), ...shuffled(words)]) {
        if (options.length >= settings().options) break;
        const text = direction === 'en-fi' ? candidate.fi[0] : candidate.en;
        if (tooClose.has(candidate) || used.has(normalize(text))) continue;
        used.add(normalize(text));
        options.push(text);
    }
    return options.sort((a, b) => a.localeCompare(b, 'fi'));
}

// Viisi sanaa, joiden käännökset eivät mene sekaisin keskenään
function pickPairs(direction) {
    const chosen = [];
    const add = (source, count) => {
        let pool = source;
        while (chosen.length < count) {
            const banned = chosen.map(word => similarWords(word, direction));
            pool = pool.filter(word => !chosen.includes(word) && !banned.some(set => set.has(word)));
            const word = pickWord(pool);
            if (!word) return;
            chosen.push(word);
        }
    };
    if (!playWords().length) return chosen;
    add(playWords(), 5);
    add(levelWords(), 3); // lyhyttä väärin menneiden listaa täydennetään tason sanoilla
    return chosen;
}

// ---------- Tulosten kirjaaminen ----------

function applyResult(stat, kind) {
    const result = [...stat];
    result[kind]++;
    if (kind === CORRECT) {
        result[STREAK]++;
    } else {
        result[STREAK] = 0;
        result[LISTED] = 1;
    }
    return result;
}

function record(word, direction, kind) {
    state.words[direction][word.en] = applyResult(statOf(word, direction), kind);
    save();
}

const readyToRemove = (word, direction) => {
    const stat = statOf(word, direction);
    return stat[LISTED] && stat[STREAK] >= settings().streak;
};

// Näyttää poistoehdotuksen alueen paikalla ja jatkaa vastauksen jälkeen
function suggestRemoval(area, suggested, direction, done) {
    const names = suggested.map(word => questionText(word, direction)).join(', ');
    const panel = make(`<div class="suggestion"><p>${suggested.length > 1
        ? `Olet osannut nämä monta kertaa peräkkäin: ${names}. Poistetaanko ne`
        : `Olet osannut sanan ${names} ${statOf(suggested[0], direction)[STREAK]} kertaa peräkkäin. Poistetaanko se`}
        väärin menneiden listalta?</p>
        <div class="two"><button type="button" class="soft" data-keep>Pidä listalla</button>
        <button type="button" class="main" data-remove>Poista listalta</button></div></div>`);
    const finish = remove => {
        suggested.forEach(word => {
            const stat = editStat(word, direction);
            if (remove) stat[LISTED] = 0;
            else stat[STREAK] = 0; // ehdotetaan uudelleen, kun putki täyttyy taas
        });
        save();
        done();
    };
    panel.querySelector('[data-keep]').addEventListener('click', () => finish(false));
    panel.querySelector('[data-remove]').addEventListener('click', () => finish(true));
    area.replaceChildren(panel);
}

// ---------- Pelinäkymä ----------

const icon = (paths, width = 2.4, box = 32) => `<svg viewBox="0 0 ${box} ${box}" fill="none" stroke="currentColor"
    stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
    choice: icon('<rect x="4" y="5" width="10" height="9" rx="2.5"/><rect x="18" y="5" width="10" height="9" rx="2.5" fill="currentColor"/><rect x="4" y="18" width="10" height="9" rx="2.5"/><rect x="18" y="18" width="10" height="9" rx="2.5"/>'),
    cards: icon('<rect x="11" y="4" width="16" height="21" rx="3"/><path d="M8 9l-4 1 5 18 12-3"/>'),
    typing: icon('<path d="M5 27l2-7L22 5l5 5-15 15zM19 8l5 5"/>'),
    tiles: icon('<rect x="4" y="4" width="24" height="24" rx="4"/><path d="M11 22l5-12 5 12M13 18h6"/>'),
    pairs: icon('<circle cx="6" cy="8" r="3"/><circle cx="6" cy="24" r="3"/><circle cx="26" cy="8" r="3"/><circle cx="26" cy="24" r="3"/><path d="M9 8c9 0 5 16 14 16M9 24c9 0 5-16 14-16"/>'),
    yes: icon('<path d="M6 17l7 7L26 9"/>', 4),
    no: icon('<path d="M8 8l16 16M24 8L8 24"/>', 4)
};

// Merkkijonot tulevat words.js:stä; pelaajan kirjoittama teksti lisätään aina textContentilla
function make(html) {
    const template = document.createElement('template');
    template.innerHTML = html.trim();
    return template.content.firstElementChild;
}

// Pisimmän sanan pituus, josta CSS laskee mahtuvan fonttikoon
const longest = text => Math.max(...text.split(/[\s-]+/).map(part => part.length), 1);

const board = $('board');
let roundKey = '';

const settingsKey = () => {
    const { level, direction, pool, mode, options } = settings();
    return [level, direction, pool, mode, options].join('|');
};

const knownText = () => {
    const pool = levelWords();
    return `Osattu ${pool.filter(word => statOf(word)[CORRECT] > 0).length} / ${pool.length}`;
};

function levelName(level = settings().level) {
    return level === 'all' ? 'Kaikki tasot' : LEVELS.find(item => item.id === level).name;
}

function nextRound() {
    const { mode, direction, pool } = settings();
    roundKey = settingsKey();
    current = null;
    $('play-title').textContent = pool === 'wrong' ? `väärin menneet (${wrongWords().length})` : '';
    $('play-level').value = settings().level;
    board.className = `board ${mode}`;

    if (mode === 'pairs') {
        const pairs = pickPairs(direction);
        if (pairs.length) return renderPairs(pairs, direction);
    } else {
        const word = pickWord();
        if (word) {
            current = { word, direction, accepted: acceptedAnswers(word, direction), answered: false };
            return ROUNDS[mode](current);
        }
    }
    board.className = 'board';
    board.replaceChildren(make(`<div class="empty"><p>Tällä tasolla ei ole väärin menneitä sanoja.</p>
        <button type="button" class="main">Pelaa kaikkia sanoja</button></div>`));
    board.querySelector('button').addEventListener('click', () => {
        settings().pool = 'all';
        save();
        nextRound();
    });
}

// Vastauksen kirjaus valinnassa ja kirjoituksessa. null = pelaaja pyysi näyttämään vastauksen.
function submit(round, text) {
    round.answered = true;
    const { word, direction, accepted } = round;
    const correct = text !== null && isCorrect(text, accepted, direction);
    record(word, direction, correct ? CORRECT : text === null ? SKIPPED : WRONG);
    const verdict = correct ? 'Oikein! ' : text === null ? '' : 'Väärin. ';
    board.querySelector('.msg').textContent = `${verdict}${questionText(word, direction)} = ${shownAnswers(word, direction).join(', ')}`;
    const foot = board.querySelector('.foot');
    if (correct && readyToRemove(word, direction)) suggestRemoval(foot, [word], direction, nextRound);
    else foot.querySelector('.next').textContent = 'Seuraava sana';
    return correct;
}

const nextButton = '<div class="foot"><button type="button" class="main next">Näytä vastaus</button></div>';

function renderChoice(round) {
    const { word, direction, accepted } = round;
    const question = questionText(word, direction);
    board.innerHTML = `<div class="bubble" lang="${direction.slice(0, 2)}" style="--n:${longest(question)}">${question}</div>
        <div class="options" lang="${direction.slice(3)}">${buildOptions(word, direction, accepted)
            .map(text => `<button type="button" class="option">${text}</button>`).join('')}</div>
        <p class="msg" role="status">${knownText()}</p>${nextButton}`;
    const options = board.querySelectorAll('.option');
    const answer = text => {
        if (round.answered) return;
        submit(round, text);
        options.forEach(button => {
            button.disabled = true;
            if (isCorrect(button.textContent, accepted, direction)) button.classList.add('ok');
            else if (button.textContent === text) button.classList.add('no');
        });
        board.querySelector('.foot .main').focus({ preventScroll: true });
    };
    options.forEach(button => button.addEventListener('click', () => answer(button.textContent)));
    board.querySelector('.next').addEventListener('click', () => round.answered ? nextRound() : answer(null));
}

// Vihkon aiemmat rivit: { question, typed, answer, correct }
let notebook = [];

function notebookLine({ question, typed, answer, correct }) {
    const line = make('<p><span></span> </p>');
    line.firstChild.textContent = `${question} –`;
    if (typed) {
        const element = document.createElement(correct ? 'span' : 's');
        element.textContent = typed;
        line.append(element, ' ');
    }
    if (!correct) line.append(make(`<span class="red">${answer}</span>`));
    return line;
}

function renderTyping(round) {
    const { word, direction, accepted } = round;
    const question = questionText(word, direction);
    board.innerHTML = `<div class="notebook"><div class="lines"></div>
        <label><span lang="${direction.slice(0, 2)}">${question} –</span><input type="text" id="typed" lang="${direction.slice(3)}"
        aria-label="${question}, vastaus" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"></label>
        <p class="red correction"></p></div><p class="msg" role="status">${knownText()}</p>${nextButton}`;
    board.querySelector('.lines').append(...notebook.slice(-12).map(notebookLine));
    const input = $('typed');
    const next = board.querySelector('.next');

    const advance = () => {
        if (round.answered) return nextRound();
        const typed = input.value.trim();
        const correct = submit(round, typed || null);
        input.classList.toggle('struck', !correct);
        if (!correct) board.querySelector('.correction').textContent = accepted[0];
        notebook = [...notebook, { question, typed, answer: accepted[0], correct }].slice(-12);
    };
    input.addEventListener('input', () => next.textContent = input.value.trim() ? 'Tarkista' : 'Näytä vastaus');
    // Kenttää ei lukita vastauksen jälkeen, koska puhelin sulkisi näppäimistön
    input.addEventListener('beforeinput', e => { if (round.answered) e.preventDefault(); });
    input.addEventListener('keydown', e => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        if (!e.repeat) advance();
    });
    next.addEventListener('pointerdown', e => e.preventDefault()); // kohdistus pysyy kentässä
    next.addEventListener('click', advance);
    input.focus({ preventScroll: true });
}

function renderCards(round) {
    const { word, direction, accepted } = round;
    const question = questionText(word, direction);
    const answer = shownAnswers(word, direction).join(', ');
    board.innerHTML = `<div class="stack"><i></i><i></i><button type="button" class="card" aria-label="${question}, käännä kortti">
        <span class="front" lang="${direction.slice(0, 2)}" style="--n:${longest(question)}">${question}</span>
        <span class="back" lang="${direction.slice(3)}" style="--n:${Math.max(longest(answer), answer.length > 40 ? 16 : 1)}">${answer}</span></button></div>
        <p class="msg" role="status">${knownText()}</p><div class="foot"></div>`;
    const card = board.querySelector('.card');
    const foot = board.querySelector('.foot');
    card.addEventListener('click', () => {
        const open = card.classList.toggle('open');
        card.setAttribute('aria-label', open ? `${question} = ${answer}` : `${question}, käännä kortti`);
        if (foot.children.length) return;
        foot.append(make(`<div class="two"><button type="button" class="soft">En tiennyt</button>
            <button type="button" class="main">Tiesin</button></div>`));
        const [no, yes] = foot.querySelectorAll('button');
        no.addEventListener('click', () => { record(word, direction, WRONG); nextRound(); });
        yes.addEventListener('click', () => knewIt(word, direction, foot));
    });
}

function knewIt(word, direction, foot) {
    record(word, direction, CORRECT);
    if (readyToRemove(word, direction)) suggestRemoval(foot, [word], direction, nextRound);
    else nextRound();
}

function renderTiles(round) {
    const { word, direction, accepted } = round;
    const question = questionText(word, direction);
    const target = [...accepted[0]];
    const fixed = target.map(char => char === ' ' || char === '-');
    const letters = target.filter((_, i) => !fixed[i]);
    let rack = shuffled(letters);
    for (let i = 0; i < 20 && rack.join('') === letters.join(''); i++) rack = shuffled(letters);
    const placed = letters.map(() => null); // vastauksen paikoissa olevien telineen laattojen numerot
    let history = []; // täytetyt paikat täyttöjärjestyksessä, viimeisin lopussa

    board.innerHTML = `<div class="question" lang="${direction.slice(0, 2)}" style="--n:${longest(question)}">${question}</div>
        <p class="msg" role="status"></p><div class="tiles slots"></div><div class="tiles rack"></div><div class="foot"></div>`;
    board.classList.toggle('small', letters.length > 10);
    const slots = board.querySelector('.slots');
    const rackArea = board.querySelector('.rack');
    const foot = board.querySelector('.foot');

    const put = (position, index) => {
        placed[position] = index;
        history = [...history.filter(other => other !== position), position];
    };
    const take = position => {
        placed[position] = null;
        history = history.filter(other => other !== position);
    };
    const isRight = position => placed[position] !== null && rack[placed[position]] === letters[position];

    // Laittaa ensimmäiseen tyhjään tai väärään paikkaan oikean kirjaimen, tarvittaessa väärästä paikasta siirtäen
    const hint = () => {
        const position = letters.findIndex((_, i) => !isRight(i));
        if (position < 0) return;
        const fits = i => rack[i] === letters[position];
        let index = rack.findIndex((_, i) => fits(i) && !placed.includes(i));
        if (index < 0) index = placed.find((i, at) => i !== null && fits(i) && !isRight(at));
        if (placed.includes(index)) take(placed.indexOf(index));
        put(position, index);
    };

    const draw = () => {
        const full = !placed.includes(null);
        const won = letters.every((_, i) => isRight(i));
        let position = 0;
        // Sanat omiin ryhmiinsä, jotta rivi vaihtuu sanojen välistä
        const groups = [[]];
        target.forEach((char, i) => {
            if (char === ' ') groups.push([]);
            else if (fixed[i]) groups[groups.length - 1].push('<span class="dash">-</span>');
            else {
                const index = placed[position++];
                groups[groups.length - 1].push(index === null
                    ? '<span class="tile hole"></span>'
                    : `<button type="button" class="tile" data-at="${position - 1}">${rack[index]}</button>`);
            }
        });
        slots.innerHTML = groups.map(group => `<div class="tiles">${group.join('')}</div>`).join('');
        slots.classList.toggle('won', won);
        rackArea.innerHTML = rack.map((char, i) =>
            `<button type="button" class="tile${placed.includes(i) ? ' used' : ''}" data-i="${i}">${char}</button>`).join('');
        board.querySelector('.msg').textContent = won
            ? `Oikein! ${question} = ${shownAnswers(word, direction).join(', ')}`
            : full ? 'Ei ihan. Palauta kirjaimia painamalla niitä.'
                : `Kokoa sana ${direction === 'en-fi' ? 'suomeksi' : 'englanniksi'}`;

        slots.querySelectorAll('button').forEach(button => {
            button.disabled = won;
            button.addEventListener('click', () => { take(Number(button.dataset.at)); draw(); });
        });
        rackArea.querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
            if (placed.includes(null)) { put(placed.indexOf(null), Number(button.dataset.i)); draw(); }
        }));

        foot.innerHTML = won
            ? `<div class="three"><button type="button" class="soft">En tiennyt</button><button type="button" class="soft">Tiesin</button>
                <button type="button" class="main">Seuraava</button></div>`
            : `<div class="three erase"><button type="button" class="soft icon" aria-label="Pyyhi viimeisin kirjain" title="Pyyhi"${history.length ? '' : ' disabled'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h11a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 20 19H9l-6.5-7zM11.5 9.5l5 5M16.5 9.5l-5 5"/></svg></button>
                <button type="button" class="soft">Anna kirjain</button><button type="button" class="soft">Näytä vastaus</button></div>`;
        const buttons = foot.querySelectorAll('button');
        if (won) {
            buttons[0].addEventListener('click', () => { record(word, direction, WRONG); nextRound(); });
            buttons[1].addEventListener('click', () => knewIt(word, direction, foot));
            buttons[2].addEventListener('click', nextRound); // ei muuta tilastoja eikä listaa
        } else {
            buttons[0].addEventListener('click', () => { take(history[history.length - 1]); draw(); });
            buttons[1].addEventListener('click', () => { hint(); draw(); });
            buttons[2].addEventListener('click', () => { letters.forEach(hint); draw(); });
        }
    };
    draw();
}

const PAIR_COLORS = ['#b3192f', '#0a5fb0', '#0d7049', '#9a4a00', '#6d25bd'];
let drawPairLines = () => {};

function renderPairs(pairs, direction) {
    const tile = (word, side) => {
        const text = side ? acceptedAnswers(word, direction)[0] : questionText(word, direction);
        return `<div class="pair" data-word="${word.en}" data-side="${side}">
            <button type="button" class="word" lang="${direction.slice(side ? 3 : 0, side ? 5 : 2)}" style="--n:${longest(text)}">${text}</button>
            ${side ? '' : `<div class="marks"><button type="button" data-kind="${CORRECT}" aria-pressed="false" aria-label="Tiesin: ${text}">${ICONS.yes}</button>
                <button type="button" data-kind="${WRONG}" aria-pressed="false" aria-label="En tiennyt: ${text}">${ICONS.no}</button></div>`}</div>`;
    };
    const right = shuffled(pairs);
    board.innerHTML = `<p class="msg" role="status">Yhdistä parit</p><div class="grid"><svg aria-hidden="true"></svg>
        ${shuffled(pairs).map((word, i) => tile(word, 0) + tile(right[i], 1)).join('')}</div>
        <div class="foot"><button type="button" class="main">Seuraavat</button></div>`;
    const lines = [];
    const marked = new Map();
    let selected = null;

    drawPairLines = () => {
        if (!board.querySelector('.grid svg')) return;
        board.querySelector('.grid svg').innerHTML = lines.map(([a, b, color]) => {
            const x1 = a.offsetLeft + a.offsetWidth, y1 = a.offsetTop + a.offsetHeight / 2;
            const x2 = b.offsetLeft, y2 = b.offsetTop + b.offsetHeight / 2;
            return `<path d="M${x1} ${y1}C${x1 + 30} ${y1} ${x2 - 30} ${y2} ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="6"/>`;
        }).join('');
    };

    const select = pair => {
        if (selected) selected.firstElementChild.classList.remove('selected');
        selected = pair;
        if (pair) pair.firstElementChild.classList.add('selected');
    };

    board.querySelectorAll('.pair').forEach(pair => pair.firstElementChild.addEventListener('click', () => {
        if (pair.classList.contains('found')) return;
        if (!selected || selected.dataset.side === pair.dataset.side) return select(selected === pair ? null : pair);
        const other = selected;
        select(null);
        if (other.dataset.word !== pair.dataset.word) {
            [other, pair].forEach(item => {
                item.firstElementChild.classList.add('no');
                setTimeout(() => item.firstElementChild.classList.remove('no'), 500);
            });
            return;
        }
        const color = PAIR_COLORS[lines.length];
        lines.push(pair.dataset.side === '1' ? [other, pair, color] : [pair, other, color]);
        [other, pair].forEach(item => {
            item.style.setProperty('--pair', color);
            item.classList.add('found');
        });
        drawPairLines();
        board.querySelector('.msg').textContent = lines.length < pairs.length
            ? `${lines.length} / ${pairs.length} löytynyt` : 'Kaikki löytyi! Merkitse, mitkä tiesit.';
    }));

    // Merkintä tallentuu heti; toinen painallus peruu sen palauttamalla lähtötilanteen
    board.querySelectorAll('.marks button').forEach(button => button.addEventListener('click', () => {
        const word = pairs.find(item => item.en === button.closest('.pair').dataset.word);
        if (!marked.has(word)) marked.set(word, { before: statOf(word, direction), kind: null });
        const mark = marked.get(word);
        const kind = Number(button.dataset.kind);
        mark.kind = mark.kind === kind ? null : kind;
        state.words[direction][word.en] = mark.kind === null ? [...mark.before] : applyResult(mark.before, mark.kind);
        save();
        button.parentElement.querySelectorAll('button').forEach(item =>
            item.setAttribute('aria-pressed', Number(item.dataset.kind) === mark.kind));
    }));

    const foot = board.querySelector('.foot');
    foot.firstElementChild.addEventListener('click', () => {
        const ready = pairs.filter(word => marked.get(word)?.kind === CORRECT && readyToRemove(word, direction));
        board.querySelectorAll('.marks button').forEach(button => button.disabled = true);
        if (ready.length) suggestRemoval(foot, ready, direction, nextRound);
        else nextRound();
    });
}

const ROUNDS = { choice: renderChoice, typing: renderTyping, cards: renderCards, tiles: renderTiles };

// ---------- Värit ----------

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const blend = (from, to, amount) => {
    const target = rgb(to);
    return '#' + rgb(from).map((value, i) =>
        Math.round(value + (target[i] - value) * amount).toString(16).padStart(2, '0')).join('');
};
const luminance = hex => {
    const [r, g, b] = rgb(hex).map(value => {
        value /= 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
    const [x, y] = [luminance(a), luminance(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const textOn = color => {
    const ink = blend(color, '#000000', 0.85);
    const white = contrast(color, '#ffffff');
    return white >= 4.5 || white > contrast(color, ink) ? '#ffffff' : ink;
};

// Koko teema kolmesta väristä: tausta, pääväri ja korostus
function deriveTheme(ground, primary, accent) {
    const text = textOn(ground);
    let soft = blend(ground, primary, 0.25);
    if (contrast(soft, text) < 4.5 || contrast(soft, ground) < 1.12) {
        const light = luminance(ground);
        soft = text === '#ffffff'
            ? (light < 0.01 ? blend(ground, '#ffffff', 0.14) : blend(ground, '#000000', 0.3))
            : (light > 0.7 ? blend(ground, '#000000', 0.1) : blend(ground, '#ffffff', 0.35));
    }
    return [ground, text, primary, textOn(primary), accent, textOn(accent), soft];
}

const HOME_COLORS = THEMES['Laivasto'];
const DEFAULT_COLORS = {
    menu: HOME_COLORS,
    settings: HOME_COLORS,
    stats: HOME_COLORS,
    choice: HOME_COLORS,
    typing: THEMES['Paperi'],
    cards: THEMES['Viini'],
    tiles: THEMES['Turkoosi'],
    pairs: THEMES['Aurinko']
};

function applyColors() {
    const { colors, own, mode } = settings();
    const theme = colors === 'default' ? DEFAULT_COLORS[view === 'play' ? mode : view]
        : colors === 'own' ? deriveTheme(...own) : THEMES[colors];
    ['ground', 'text', 'primary', 'primary-text', 'accent', 'accent-text', 'soft'].forEach((name, i) =>
        document.documentElement.style.setProperty(`--${name}`, theme[i]));
    document.querySelector('meta[name="theme-color"]').content = theme[0];
}

// ---------- Päävalikko ----------

function renderMenu() {
    const { level, mode, pool } = settings();
    const wrong = pool === 'wrong';
    $('pool-note').hidden = !wrong;
    $('levels').innerHTML = [...LEVELS.map(item => item.id), 'all'].map(id => {
        const list = id === 'all' ? words : words.filter(word => word.level === id);
        const done = list.filter(word => statOf(word)[CORRECT] > 0).length;
        const listed = list.filter(word => statOf(word)[LISTED]).length;
        return `<button type="button" data-level="${id}" aria-pressed="${id === level}"><span>${levelName(id)}</span>
            <small>${wrong ? `${listed} väärin mennyttä` : `${done} / ${list.length}`}</small>
            <span class="bar"><i style="width:${done / list.length * 100}%"></i></span></button>`;
    }).join('');
    $('modes').innerHTML = Object.entries(MODES).map(([id, name]) =>
        `<button type="button" data-mode="${id}" aria-pressed="${id === mode}">${ICONS[id]}${name}</button>`).join('');
}

const chooseFrom = (container, key, data) => $(container).addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    settings()[key] = button.dataset[data];
    save();
    [...$(container).children].forEach(item => item.setAttribute('aria-pressed', item === button));
});

// ---------- Asetukset ----------

function renderSettings() {
    renderReset();
    const s = settings();
    $('direction-value').textContent = s.direction === 'en-fi' ? 'englanti → suomi' : 'suomi → englanti';
    $('pool-value').textContent = s.pool === 'wrong' ? 'väärin menneet' : 'kaikki';
    $('options-value').textContent = s.options;
    $('streak-value').textContent = s.streak;
    $('default-colors').setAttribute('aria-pressed', s.colors === 'default');
    $('own-colors').setAttribute('aria-pressed', s.colors === 'own');
    document.querySelectorAll('#themes button').forEach(button =>
        button.setAttribute('aria-pressed', button.dataset.theme === s.colors));
    $('copy-theme').hidden = !THEMES[s.colors];
    $('copy-theme-value').textContent = s.colors;
    ['own-ground', 'own-primary', 'own-accent'].forEach((id, i) => $(id).value = s.own[i]);

    const answered = Object.values(state.words[s.direction]);
    $('answered-value').textContent = answered.filter(stat => stat[CORRECT] + stat[WRONG] + stat[SKIPPED] > 0).length;
    $('totals').textContent = 'Yhteensä: ' + [CORRECT, WRONG, SKIPPED].map((index, i) => ['oikein', 'väärin', 'ohitettu'][i] + ' '
        + answered.reduce((total, stat) => total + stat[index], state.base[s.direction][index])).join(', ');
}

function changeSetting(key, value) {
    settings()[key] = value;
    save();
    renderSettings();
    applyColors();
}

// ---------- Vastatut sanat ----------

const STATS_PAGE = 100;
const stats = { sort: 'wrong', reverse: false, limit: STATS_PAGE };

// Lajittelun oletussuunta: sanat aakkosittain, luvut suurimmasta pienimpään
const compareWords = (a, b) => a.word.en.localeCompare(b.word.en, 'en');
const descending = index => (a, b) => b.stat[index] - a.stat[index];
const SORTS = {
    word: [compareWords],
    wrong: [descending(WRONG), descending(SKIPPED)],
    skipped: [descending(SKIPPED), descending(WRONG)],
    correct: [descending(CORRECT)],
    listed: [descending(LISTED), descending(WRONG)]
};

function statsRows() {
    const level = $('stats-level').value;
    const direction = $('stats-direction').value;
    const onlyListed = $('stats-pool').value === 'wrong';
    const search = normalize($('stats-search').value);
    const [primary, ...rest] = SORTS[stats.sort];
    const sign = stats.reverse ? -1 : 1;
    return words
        .filter(word => level === 'all' || word.level === level)
        .map(word => ({ word, stat: statOf(word, direction) }))
        .filter(({ word, stat }) => (onlyListed ? stat[LISTED] : stat[CORRECT] + stat[WRONG] + stat[SKIPPED] > 0)
            && [word.en, ...word.fi].some(text => normalize(text).includes(search)))
        .sort((a, b) => sign * primary(a, b)
            || rest.reduce((result, compare) => result || compare(a, b), 0) || compareWords(a, b));
}

function renderStats() {
    const rows = statsRows();
    const direction = $('stats-direction').value;
    $('stats-count').textContent = rows.length ? `${rows.length} sanaa` : 'Ei sanoja näillä valinnoilla.';
    $('stats-table').hidden = !rows.length;
    $('stats-more').hidden = rows.length <= stats.limit;

    document.querySelectorAll('#stats-table th').forEach(th => {
        if (th.dataset.sort !== stats.sort) th.removeAttribute('aria-sort');
        else th.setAttribute('aria-sort', (stats.sort === 'word') !== stats.reverse ? 'ascending' : 'descending');
    });

    $('stats-rows').replaceChildren(...rows.slice(0, stats.limit).map(({ word, stat }) => {
        const row = document.createElement('tr');
        const name = row.insertCell();
        const translation = document.createElement('small');
        translation.textContent = word.shown.join(', ');
        name.append(word.en, translation);
        [WRONG, SKIPPED, CORRECT].forEach(index => row.insertCell().textContent = stat[index]);

        // Rivi jää näkyviin, vaikka valinnan poistaa, jotta vahingon voi perua
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = !!stat[LISTED];
        checkbox.setAttribute('aria-label', `${word.en} väärin menneiden listalla`);
        checkbox.addEventListener('change', () => {
            editStat(word, direction)[LISTED] = checkbox.checked ? 1 : 0;
            save();
        });
        row.insertCell().append(checkbox);
        return row;
    }));
}

function refreshStats() {
    stats.limit = STATS_PAGE;
    renderStats();
}


// ---------- Näkymät ----------

// Näkymä on osoitteessa, jotta puhelimen paluunappi toimii
const VIEWS = { '': 'menu', '#peli': 'play', '#asetukset': 'settings', '#sanat': 'stats' };
let view = 'menu';

function showView() {
    view = VIEWS[location.hash] || 'menu';
    Object.values(VIEWS).forEach(name => $(`${name}-view`).hidden = name !== view);
    applyColors();
    if (view === 'menu') renderMenu();
    if (view === 'settings') {
        toggleReset(false);
        renderSettings();
    }
    if (view === 'stats') {
        $('stats-level').value = settings().level;
        $('stats-direction').value = settings().direction;
        $('stats-search').value = '';
        refreshStats();
    }
    if (view === 'play') {
        // Kesken oleva sana säilyy, jos asetuksissa ei muutettu peliin vaikuttavaa
        if (roundKey !== settingsKey()) nextRound();
        else if ($('typed')) $('typed').focus({ preventScroll: true });
        drawPairLines();
    }
    window.scrollTo(0, 0);
}

const depth = () => (history.state && history.state.depth) || 0;

function open(hash) {
    history.pushState({ depth: depth() + 1 }, '', hash);
    showView();
}

function goBack() {
    if (depth() > 0) return history.back();
    history.replaceState(null, '', location.pathname + location.search);
    showView();
}

// ---------- Tapahtumat ----------

['stats-level', 'play-level'].forEach(id =>
    $(id).append(...LEVELS.map(level => new Option(level.name, level.id)), new Option('Kaikki tasot', 'all')));
$('themes').innerHTML = Object.entries(THEMES).map(([name, colors]) => `<button type="button" data-theme="${name}" aria-label="${name}" title="${name}">
    <i style="background:conic-gradient(${colors[4]} 0 25%,${colors[2]} 0 50%,${colors[0]} 0)"></i></button>`).join('');

$('play-level').addEventListener('change', e => {
    settings().level = e.target.value;
    save();
    nextRound();
});
chooseFrom('levels', 'level', 'level');
chooseFrom('modes', 'mode', 'mode');
$('start').addEventListener('click', () => {
    roundKey = '';
    notebook = [];
    open('#peli');
});
document.querySelectorAll('[data-open]').forEach(button => button.addEventListener('click', () => open(button.dataset.open)));
document.querySelectorAll('[data-back]').forEach(button => button.addEventListener('click', goBack));
window.addEventListener('popstate', showView);

$('direction').addEventListener('click', () => changeSetting('direction', settings().direction === 'en-fi' ? 'fi-en' : 'en-fi'));
$('pool').addEventListener('click', () => changeSetting('pool', settings().pool === 'all' ? 'wrong' : 'all'));
$('play-all').addEventListener('click', () => {
    changeSetting('pool', 'all');
    renderMenu();
    $('start').focus();
});
[['options', 2, 50], ['streak', 1, 20]].forEach(([key, min, max]) =>
    document.querySelectorAll(`[data-step="${key}"]`).forEach(button => button.addEventListener('click', () =>
        changeSetting(key, clamp(settings()[key] + Number(button.dataset.by), min, max, min)))));
$('default-colors').addEventListener('click', () => changeSetting('colors', 'default'));
$('own-colors').addEventListener('click', () => changeSetting('colors', 'own'));
$('themes').addEventListener('click', e => {
    const button = e.target.closest('button');
    if (button) changeSetting('colors', button.dataset.theme);
});
// Teeman tausta, pääväri ja korostus omien värien pohjaksi
$('copy-theme').addEventListener('click', () => {
    const [ground, , primary, , accent] = THEMES[settings().colors];
    settings().own = [ground, primary, accent];
    changeSetting('colors', 'own');
    $('own-colors').focus();
});
['own-ground', 'own-primary', 'own-accent'].forEach((id, i) => $(id).addEventListener('input', e => {
    settings().own[i] = e.target.value;
    changeSetting('colors', 'own');
}));

['stats-level', 'stats-pool', 'stats-direction'].forEach(id => $(id).addEventListener('change', refreshStats));
$('stats-search').addEventListener('input', refreshStats);
$('stats-more').addEventListener('click', () => {
    stats.limit += STATS_PAGE;
    renderStats();
});
document.querySelectorAll('#stats-table th').forEach(th => th.querySelector('button').addEventListener('click', () => {
    stats.reverse = stats.sort === th.dataset.sort && !stats.reverse;
    stats.sort = th.dataset.sort;
    refreshStats();
}));

// Nollaus: kaikki tasot tai yksi taso, aina molemmat kielisuunnat
function renderReset() {
    const used = level => words.filter(word => (level === 'all' || word.level === level)
        && DIRECTIONS.some(direction => state.words[direction][word.en])).length;
    $('delete-levels').innerHTML = ['all', ...LEVELS.map(level => level.id)].map(id => {
        const count = used(id);
        return `<button type="button" data-level="${id}"${count || id === 'all' ? '' : ' disabled'}><span>${levelName(id)}</span>
            <span>${count === 1 ? '1 sana' : `${count} sanaa`}</span></button>`;
    }).join('');
}

function toggleReset(show) {
    $('delete-levels').hidden = !show;
    $('delete-score').setAttribute('aria-expanded', show);
}

$('delete-score').addEventListener('click', () => {
    toggleReset($('delete-levels').hidden);
    if (!$('delete-levels').hidden) $('delete-levels').scrollIntoView({ block: 'nearest' });
});
$('delete-levels').addEventListener('click', e => {
    const level = e.target.closest('button')?.dataset.level;
    if (!level) return;
    const target = level === 'all' ? 'kaikkien tasojen' : `tason ${levelName(level)}`;
    if (!confirm(`Haluatko varmasti nollata ${target} pisteet ja väärin menneiden listan molemmista kielisuunnista?`)) return;
    if (level === 'all') {
        state = { ...defaultState(), settings: settings() };
    } else {
        words.filter(word => word.level === level).forEach(word =>
            DIRECTIONS.forEach(direction => delete state.words[direction][word.en]));
    }
    save();
    roundKey = '';
    notebook = [];
    renderSettings();
    $('delete-score').focus();
});

$('export-data').addEventListener('click', () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: 'application/json' }));
    link.download = `sanapeli-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
});

$('import-data').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    let imported = null;
    try {
        imported = validateState(JSON.parse(await file.text()));
    } catch (error) { /* käsitellään alla */ }
    e.target.value = '';
    if (!imported) {
        alert('Tiedosto ei ole kelvollinen varmuuskopio.');
        return;
    }
    if (!confirm('Korvataanko tämän laitteen pisteet varmuuskopiolla?')) return;
    state = imported;
    save();
    roundKey = '';
    renderSettings();
    applyColors();
});

// Toinen välilehti tallensi: otetaan sen tila käyttöön, ettei tätä vanhempaa
// tilaa kirjoiteta sen päälle
window.addEventListener('storage', e => {
    if (e.key !== STORAGE_KEY) return;
    const saved = validateState(readJson(STORAGE_KEY));
    if (!saved) return;
    saved.settings = settings();
    state = saved;
    if (view === 'menu') renderMenu();
    if (view === 'stats') renderStats();
});

// Näppäimistön auetessa peli mahtuu sen yläpuolelle
function fitHeight() {
    document.documentElement.style.setProperty('--height', `${window.visualViewport ? visualViewport.height : innerHeight}px`);
    if (view === 'play' && document.activeElement === $('typed')) window.scrollTo(0, 0);
    drawPairLines();
}
(window.visualViewport || window).addEventListener('resize', fitHeight);

// Pyydetään selainta olemaan poistamatta tietoja automaattisesti tilan loppuessa
if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
}

fitHeight();
showView();
