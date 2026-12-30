'use strict';

// Kaikki pelin tiedot ovat yhdessä localStorage-avaimessa. Avain alkaa pelin
// nimellä, koska muut saman osoitteen pelit käyttävät samaa tallennustilaa.
const STORAGE_KEY = 'sanat.tila';
const DIRECTIONS = ['en-fi', 'fi-en'];

// Sanan tilasto on taulukko, jotta tallennus pysyy pienenä.
const CORRECT = 0, WRONG = 1, SKIPPED = 2, STREAK = 3, LISTED = 4;
const EMPTY_STAT = [0, 0, 0, 0, 0];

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
    return { en, fi: fi.split('|'), level: level.id };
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

function isCorrect(answer, accepted, direction) {
    const forms = [normalize(answer)];
    if (direction === 'fi-en') forms.push(forms[0].replace(/^(to|a|an|the) /, ''));
    return accepted.some(item => forms.includes(normalize(item)));
}

// ---------- Tallennus ----------

function defaultState() {
    return {
        version: 2,
        settings: { level: '1', direction: 'en-fi', pool: 'all', input: 'choice', options: 10, streak: 3 },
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
    pick('input', ['choice', 'typing']);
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

// ---------- Pelin kulku ----------

let current = null;   // { word, direction, accepted, answered }
let recent = [];      // viimeksi kysytyt, jotta sama sana ei toistu heti

function levelWords() {
    const level = settings().level;
    return level === 'all' ? words : words.filter(word => word.level === level);
}

const wrongWords = () => levelWords().filter(word => statOf(word)[LISTED]);

const randomItem = items => items[Math.floor(Math.random() * items.length)];

function shuffled(items) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function pickWord() {
    let pool = settings().pool === 'wrong' ? wrongWords() : levelWords();
    if (!pool.length) return null;
    const avoid = recent.slice(-Math.min(5, pool.length - 1));
    if (pool.length > 1) pool = pool.filter(word => !avoid.includes(word));
    if (settings().pool === 'all') {
        // Vähiten kertoja osatut ensin
        const fewest = Math.min(...pool.map(word => statOf(word)[CORRECT]));
        pool = pool.filter(word => statOf(word)[CORRECT] === fewest);
    }
    return randomItem(pool);
}

// Vaihtoehdot, joista tasan yksi on oikein
function buildOptions(word, direction, accepted) {
    // Pois jätetään myös sanat, joilla on yhteinen suomennos oikean vastauksen
    // kanssa: ne olisivat liian lähellä oikeaa.
    const correctWords = direction === 'en-fi' ? [word] : [word, ...sharingFinnish(word.fi[0])];
    const tooClose = new Set(correctWords.flatMap(w => w.fi.flatMap(sharingFinnish)));

    // Välillä näytetään jokin muu oikea vastaus kuin tavallisin
    const proper = accepted.filter(answer => !answer.startsWith('-'));
    const options = [Math.random() < 0.3 && proper.length ? randomItem(proper) : accepted[0]];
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

function nextQuestion() {
    const word = pickWord();
    const { direction, input } = settings();
    $('feedback').textContent = '';
    $('feedback').className = '';
    $('suggestion').hidden = true;
    $('game').hidden = !word;
    $('empty').hidden = !!word;
    current = null;
    renderScore();
    if (!word) return;

    recent = [...recent, word].slice(-5);
    current = { word, direction, accepted: acceptedAnswers(word, direction), answered: false };
    $('question').textContent = questionText(word, direction);
    $('question').lang = direction.slice(0, 2);
    $('next-button').textContent = 'Näytä vastaus';

    const typing = input === 'typing';
    $('typing-form').hidden = !typing;
    $('answers').hidden = typing;
    $('answers').replaceChildren();
    if (typing) {
        $('typed-answer').value = '';
        $('typed-answer').disabled = $('check-button').disabled = false;
        $('typed-answer').lang = direction.slice(3);
        $('typed-answer').focus();
    } else {
        $('answers').lang = direction.slice(3);
        $('answers').append(...buildOptions(word, direction, current.accepted).map(text => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'answer-button';
            button.textContent = text;
            button.addEventListener('click', () => answer(text));
            return button;
        }));
    }
}

// Vastaus tekstinä, tai null kun pelaaja pyysi näyttämään vastauksen
function answer(text) {
    if (!current || current.answered) return;
    current.answered = true;
    const { word, direction, accepted } = current;
    const correct = text !== null && isCorrect(text, accepted, direction);
    const stat = editStat(word, direction);

    if (correct) {
        stat[CORRECT]++;
        stat[STREAK]++;
    } else {
        stat[text === null ? SKIPPED : WRONG]++;
        stat[STREAK] = 0;
        stat[LISTED] = 1;
    }
    save();

    document.querySelectorAll('.answer-button').forEach(button => {
        button.disabled = true;
        if (isCorrect(button.textContent, accepted, direction)) button.classList.add('correct');
        else if (button.textContent === text) button.classList.add('wrong');
    });
    $('typed-answer').disabled = $('check-button').disabled = true;

    const verdict = correct ? 'Oikein! ' : text === null ? '' : 'Väärin. ';
    $('feedback').textContent = `${verdict}${questionText(word, direction)} = ${accepted.join(', ')}`;
    $('feedback').className = correct ? 'correct-text' : 'wrong-text';

    if (correct && stat[LISTED] && stat[STREAK] >= settings().streak) {
        $('suggestion-text').textContent =
            `Olet vastannut tähän oikein ${stat[STREAK]} kertaa peräkkäin. Poistetaanko sana väärin menneiden listalta?`;
        $('suggestion').hidden = false;
    }
    renderScore();
    $('next-button').textContent = 'Seuraava sana';
    $('next-button').focus();
}

function answerSuggestion(remove) {
    const stat = editStat(current.word, current.direction);
    if (remove) stat[LISTED] = 0;
    else stat[STREAK] = 0; // ehdotetaan uudelleen, kun putki täyttyy taas
    save();
    $('suggestion').hidden = true;
    renderScore();
    $('next-button').focus();
}

// ---------- Näyttäminen ----------

function renderScore() {
    const pool = levelWords();
    const sum = index => pool.reduce((total, word) => total + statOf(word)[index], 0);
    $('correct-count').textContent = sum(CORRECT);
    $('wrong-count').textContent = sum(WRONG);
    $('skipped-count').textContent = sum(SKIPPED);
    $('known').textContent = `Osattu ${pool.filter(word => statOf(word)[CORRECT] > 0).length} / ${pool.length} sanaa`;
    $('pool-select').options[1].textContent = `Väärin menneet (${wrongWords().length})`;

    const { level, direction, pool: played } = settings();
    const parts = [level === 'all' ? 'Kaikki tasot' : LEVELS.find(item => item.id === level).name,
        direction === 'en-fi' ? 'englanti → suomi' : 'suomi → englanti'];
    if (played === 'wrong') parts.push(`väärin menneet (${wrongWords().length})`);
    $('summary').textContent = parts.join(' · ');
}

function renderSettings() {
    const s = settings();
    $('level-select').value = s.level;
    $('direction-select').value = s.direction;
    $('pool-select').value = s.pool;
    $('input-select').value = s.input;
    $('options-count').value = s.options;
    $('options-setting').hidden = s.input !== 'choice';
    $('streak-count').value = s.streak;

    $('totals').textContent = 'Kaikki tasot yhteensä: ' + [CORRECT, WRONG, SKIPPED].map((index, i) =>
        ['oikein', 'väärin', 'ohitettu'][i] + ' ' + Object.values(state.words[s.direction])
            .reduce((total, stat) => total + stat[index], state.base[s.direction][index])).join(', ');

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
        translation.textContent = word.fi.join(', ');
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

// Näkymä on osoitteessa (#sanat), jotta puhelimen paluunappi toimii
function showView() {
    const showStats = location.hash === '#sanat';
    $('game-view').hidden = showStats;
    $('stats-view').hidden = !showStats;
    if (showStats) {
        $('stats-level').value = settings().level;
        $('stats-direction').value = settings().direction;
        $('stats-search').value = '';
        refreshStats();
    } else if (current) {
        renderScore();
    } else {
        nextQuestion();
    }
    window.scrollTo(0, 0);
}

function changeSetting(key, value) {
    settings()[key] = value;
    save();
    renderSettings();
    nextQuestion();
}

// ---------- Tapahtumat ----------

LEVELS.forEach(level => {
    const count = words.filter(word => word.level === level.id).length;
    $('level-select').add(new Option(`${level.name} (${count})`, level.id));
});
$('level-select').add(new Option(`Kaikki tasot (${words.length})`, 'all'));
$('stats-level').append(...[...$('level-select').options].map(option => option.cloneNode(true)));

$('level-select').addEventListener('change', e => changeSetting('level', e.target.value));
$('direction-select').addEventListener('change', e => changeSetting('direction', e.target.value));
$('pool-select').addEventListener('change', e => changeSetting('pool', e.target.value));
$('input-select').addEventListener('change', e => changeSetting('input', e.target.value));
$('options-count').addEventListener('change', e => changeSetting('options', clamp(e.target.value, 2, 50, 10)));
$('streak-count').addEventListener('change', e => {
    settings().streak = clamp(e.target.value, 1, 20, 3);
    save();
    renderSettings();
});

$('next-button').addEventListener('click', () => {
    if (current && !current.answered) answer(null);
    else nextQuestion();
});
$('typing-form').addEventListener('submit', e => {
    e.preventDefault();
    if ($('typed-answer').value.trim()) answer($('typed-answer').value);
});
$('remove-word').addEventListener('click', () => answerSuggestion(true));
$('keep-word').addEventListener('click', () => answerSuggestion(false));
$('play-all').addEventListener('click', () => changeSetting('pool', 'all'));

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
window.addEventListener('hashchange', showView);

$('settings-button').addEventListener('click', () => {
    renderSettings();
    $('settings-menu').showModal();
});
$('close-settings-button').addEventListener('click', () => $('settings-menu').close());
$('stats-link').addEventListener('click', () => $('settings-menu').close());
$('settings-menu').addEventListener('close', () => {
    if (settings().input === 'typing' && current && !current.answered) $('typed-answer').focus();
});

$('delete-score').addEventListener('click', () => {
    if (!confirm('Haluatko varmasti nollata kaikkien tasojen pisteet ja väärin menneiden listat?')) return;
    state = { ...defaultState(), settings: settings() };
    save();
    renderSettings();
    nextQuestion();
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
    renderSettings();
    nextQuestion();
});

// Toinen välilehti tallensi: otetaan sen tila käyttöön, ettei tätä vanhempaa
// tilaa kirjoiteta sen päälle
window.addEventListener('storage', e => {
    if (e.key !== STORAGE_KEY) return;
    const saved = validateState(readJson(STORAGE_KEY));
    if (!saved) return;
    saved.settings = settings();
    state = saved;
    renderScore();
    if (!$('stats-view').hidden) renderStats();
});

// Pyydetään selainta olemaan poistamatta tietoja automaattisesti tilan loppuessa
if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
}

renderSettings();
showView();
