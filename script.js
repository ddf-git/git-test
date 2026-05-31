// ============================================================
//  四级单词背词助手 — 主逻辑
// ============================================================

// ---------- 状态 ----------
const STORAGE_KEY = 'cet4_progress';
let progress = {};        // { word: true } 已掌握
let knownWords = new Set();
let currentCardIndex = 0;
let cardOrder = [];       // 卡片模式的单词索引顺序
let quizQuestions = [];   // 测验题目列表
let quizIndex = 0;
let quizCorrect = 0;
let quizWrong = 0;
let quizAnswered = false;

// ============================================================
//  发音 (Web Speech API)
// ============================================================
let speechSynth = null;
let speechVoice = null;

function initSpeech() {
    if (typeof window.speechSynthesis === 'undefined') return;
    speechSynth = window.speechSynthesis;
    const voices = speechSynth.getVoices();
    selectEnglishVoice(voices);
    speechSynth.onvoiceschanged = () => {
        selectEnglishVoice(speechSynth.getVoices());
    };
}

function selectEnglishVoice(voices) {
    speechVoice = voices.find(v => v.lang.startsWith('en-US'))
                || voices.find(v => v.lang.startsWith('en'))
                || null;
}

function speak(word) {
    if (!speechSynth) {
        if (typeof window.speechSynthesis !== 'undefined') {
            speechSynth = window.speechSynthesis;
        } else {
            return;
        }
    }
    speechSynth.cancel();
    const utter = new SpeechSynthesisUtterance(word);
    utter.lang = 'en-US';
    utter.rate = 0.85;
    utter.pitch = 1.0;
    if (speechVoice) utter.voice = speechVoice;
    speechSynth.speak(utter);
}

// DOM 缓存
const $ = id => document.getElementById(id);
const els = {
    totalCount: $('total-count'),
    knownCount: $('known-count'),
    progressFill: $('progress-fill'),
    tabs: document.querySelectorAll('.tab'),
    panels: {
        browse: $('panel-browse'),
        card: $('panel-card'),
        quiz: $('panel-quiz'),
    },
    wordList: $('word-list'),
    searchInput: $('search-input'),
    categoryFilter: $('category-filter'),

    cardWord: $('card-word'),
    cardMeaning: $('card-meaning'),
    cardExample: $('card-example'),
    flashcard: $('flashcard'),
    cardRemaining: $('card-remaining'),
    cardKnown: $('card-known'),
    cardForgot: $('card-forgot'),
    cardKnownBtn: $('card-known-btn'),
    cardPrev: $('card-prev'),
    cardNext: $('card-next'),
    cardShuffle: $('card-shuffle'),

    quizNum: $('quiz-num'),
    quizTotal: $('quiz-total'),
    quizCorrectEl: $('quiz-correct'),
    quizWrongEl: $('quiz-wrong'),
    quizQuestion: $('quiz-question'),
    quizOptions: $('quiz-options'),
    quizFeedback: $('quiz-feedback'),
    quizNext: $('quiz-next'),
    quizRestart: $('quiz-restart'),

    resetProgress: $('reset-progress'),
};

// ============================================================
//  进度管理 (localStorage)
// ============================================================
function loadProgress() {
    try {
        const data = localStorage.getItem(STORAGE_KEY);
        progress = data ? JSON.parse(data) : {};
    } catch {
        progress = {};
    }
    knownWords = new Set(Object.keys(progress));
}

function saveProgress() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
}

function markKnown(word) {
    progress[word] = true;
    knownWords.add(word);
    saveProgress();
    updateProgress();
}

function markUnknown(word) {
    delete progress[word];
    knownWords.delete(word);
    saveProgress();
    updateProgress();
}

function updateProgress() {
    const total = VOCAB_DATA.length;
    const known = knownWords.size;
    els.totalCount.textContent = total;
    els.knownCount.textContent = known;
    const pct = total > 0 ? (known / total * 100) : 0;
    els.progressFill.style.width = pct.toFixed(1) + '%';
}

// ============================================================
//  Tab 切换
// ============================================================
els.tabs.forEach(tab => {
    tab.addEventListener('click', () => {
        els.tabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        Object.keys(els.panels).forEach(key => {
            els.panels[key].classList.toggle('active', key === tab.dataset.tab);
        });
        // 进入卡片/测验时刷新
        if (tab.dataset.tab === 'card') initCard();
        if (tab.dataset.tab === 'quiz') initQuiz();
    });
});

// ============================================================
//  词库模式 (浏览)
// ============================================================
function renderBrowse(words) {
    const list = words || VOCAB_DATA;
    if (list.length === 0) {
        els.wordList.innerHTML = `<div class="empty-state"><div class="icon">🔍</div>没有找到匹配的单词</div>`;
        return;
    }
    els.wordList.innerHTML = list.map((w, i) => {
        const idx = VOCAB_DATA.indexOf(w);
        const isKnown = knownWords.has(w.word);
        return `
            <div class="word-item ${isKnown ? 'known' : ''}" data-index="${idx}">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="en">${w.word}</span>
                    <button class="speaker-btn" data-word="${w.word}" title="发音">🔊</button>
                    <span class="tag">${w.category}</span>
                    <br/>
                    <span class="zh">${w.meaning}</span>
                </div>
                <button class="mark-known" data-word="${w.word}" title="${isKnown ? '取消掌握' : '标记为已掌握'}">
                    ${isKnown ? '✅' : '⬜'}
                </button>
            </div>
        `;
    }).join('');

    // 发音按钮
    els.wordList.querySelectorAll('.speaker-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            speak(btn.dataset.word);
        });
    });

    // 标记/取消掌握
    els.wordList.querySelectorAll('.mark-known').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const word = btn.dataset.word;
            if (knownWords.has(word)) {
                markUnknown(word);
            } else {
                markKnown(word);
            }
            renderBrowse(getFilteredWords());
        });
    });
}

function getFilteredWords() {
    const query = els.searchInput.value.trim().toLowerCase();
    const cat = els.categoryFilter.value;
    return VOCAB_DATA.filter(w => {
        if (cat !== 'all' && w.category !== cat) return false;
        if (query) {
            return w.word.toLowerCase().includes(query) ||
                   w.meaning.includes(query);
        }
        return true;
    });
}

els.searchInput.addEventListener('input', () => renderBrowse(getFilteredWords()));
els.categoryFilter.addEventListener('change', () => renderBrowse(getFilteredWords()));

// ============================================================
//  卡片模式
// ============================================================
function initCard() {
    // 未掌握的单词
    const unknown = VOCAB_DATA.filter(w => !knownWords.has(w.word));
    if (unknown.length === 0) {
        els.cardWord.textContent = '🎉 全部掌握！';
        els.cardMeaning.textContent = '太棒了，所有单词都已经记住了！';
        els.cardExample.textContent = '';
        els.cardRemaining.textContent = '0';
        els.cardKnown.textContent = knownWords.size;
        return;
    }
    // 随机顺序
    cardOrder = unknown.map((_, i) => VOCAB_DATA.indexOf(unknown[i]));
    // Fisher-Yates 洗牌
    for (let i = cardOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cardOrder[i], cardOrder[j]] = [cardOrder[j], cardOrder[i]];
    }
    currentCardIndex = 0;
    els.flashcard.classList.remove('flipped');
    showCard();
}

function showCard() {
    if (cardOrder.length === 0) return;
    const idx = cardOrder[currentCardIndex];
    const w = VOCAB_DATA[idx];
    els.cardWord.innerHTML = `${w.word} <button class="speaker-btn speaker-inline" data-word="${w.word}" title="发音">🔊</button>`;
    els.cardMeaning.textContent = w.meaning;
    els.cardExample.textContent = `💬 ${w.example}`;
    els.flashcard.classList.remove('flipped');
    els.cardRemaining.textContent = cardOrder.length;
    els.cardKnown.textContent = knownWords.size;

    // 绑定卡片正面发音按钮
    const spkr = els.cardWord.querySelector('.speaker-inline');
    if (spkr) {
        spkr.addEventListener('click', (e) => {
            e.stopPropagation();
            speak(spkr.dataset.word);
        });
    }

    // 自动发音
    speak(w.word);
}

// 点击翻转
els.flashcard.addEventListener('click', () => {
    if (cardOrder.length === 0) return;
    els.flashcard.classList.toggle('flipped');
});

// 认识 / 不认识
els.cardKnownBtn.addEventListener('click', () => {
    if (cardOrder.length === 0) return;
    const idx = cardOrder[currentCardIndex];
    const w = VOCAB_DATA[idx];
    markKnown(w.word);
    cardOrder.splice(currentCardIndex, 1);
    if (cardOrder.length === 0) {
        initCard();
    } else {
        if (currentCardIndex >= cardOrder.length) currentCardIndex = cardOrder.length - 1;
        showCard();
    }
});

els.cardForgot.addEventListener('click', () => {
    if (cardOrder.length === 0) return;
    // 移到末尾重学
    const item = cardOrder.splice(currentCardIndex, 1)[0];
    cardOrder.push(item);
    if (currentCardIndex >= cardOrder.length) currentCardIndex = 0;
    showCard();
});

els.cardPrev.addEventListener('click', () => {
    if (cardOrder.length === 0) return;
    currentCardIndex = (currentCardIndex - 1 + cardOrder.length) % cardOrder.length;
    showCard();
});

els.cardNext.addEventListener('click', () => {
    if (cardOrder.length === 0) return;
    currentCardIndex = (currentCardIndex + 1) % cardOrder.length;
    showCard();
});

els.cardShuffle.addEventListener('click', () => {
    if (cardOrder.length === 0) return;
    for (let i = cardOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cardOrder[i], cardOrder[j]] = [cardOrder[j], cardOrder[i]];
    }
    currentCardIndex = 0;
    showCard();
});

// 键盘快捷键: 空格翻转, 左右箭头导航
document.addEventListener('keydown', (e) => {
    if (!document.querySelector('.tab[data-tab="card"].active')) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === ' ') {
        e.preventDefault();
        els.flashcard.click();
    }
    if (e.key === 'ArrowLeft') els.cardPrev.click();
    if (e.key === 'ArrowRight') els.cardNext.click();
});

// ============================================================
//  测验模式
// ============================================================
function initQuiz() {
    // 从未掌握或全部单词中选题
    const pool = VOCAB_DATA.filter(w => !knownWords.has(w.word));
    const source = pool.length >= 4 ? pool : VOCAB_DATA;

    // 随机选 10 题（或更少）
    const shuffled = [...source];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const count = Math.min(10, shuffled.length);
    quizQuestions = shuffled.slice(0, count);

    quizIndex = 0;
    quizCorrect = 0;
    quizWrong = 0;
    quizAnswered = false;
    els.quizNext.disabled = true;
    els.quizFeedback.textContent = '';
    els.quizFeedback.className = 'quiz-feedback';
    showQuizQuestion();
}

function showQuizQuestion() {
    if (quizIndex >= quizQuestions.length) {
        showQuizResult();
        return;
    }
    const w = quizQuestions[quizIndex];
    els.quizNum.textContent = quizIndex + 1;
    els.quizTotal.textContent = quizQuestions.length;
    els.quizCorrectEl.textContent = quizCorrect;
    els.quizWrongEl.textContent = quizWrong;

    // 显示英文 + 发音按钮，选中文
    els.quizQuestion.innerHTML = `${w.word} <button class="speaker-btn speaker-inline" data-word="${w.word}" title="发音">🔊</button>`;
    const spkr = els.quizQuestion.querySelector('.speaker-inline');
    if (spkr) {
        spkr.addEventListener('click', (e) => {
            e.stopPropagation();
            speak(spkr.dataset.word);
        });
    }

    // 生成选项：1 正确 + 3 干扰
    let options = [w.meaning];
    const others = VOCAB_DATA.filter(x => x.meaning !== w.meaning);
    const shuffledOthers = [...others];
    for (let i = shuffledOthers.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffledOthers[i], shuffledOthers[j]] = [shuffledOthers[j], shuffledOthers[i]];
    }
    for (let i = 0; i < 3 && i < shuffledOthers.length; i++) {
        options.push(shuffledOthers[i].meaning);
    }
    // 打乱选项
    for (let i = options.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [options[i], options[j]] = [options[j], options[i]];
    }

    els.quizOptions.innerHTML = options.map(opt =>
        `<div class="quiz-option" data-meaning="${opt.replace(/"/g, '&quot;')}">${opt}</div>`
    ).join('');

    quizAnswered = false;
    els.quizNext.disabled = true;
    els.quizFeedback.textContent = '';

    // 点击选项
    els.quizOptions.querySelectorAll('.quiz-option').forEach(el => {
        el.addEventListener('click', () => {
            if (quizAnswered) return;
            quizAnswered = true;
            const selected = el.dataset.meaning;
            const isCorrect = selected === w.meaning;

            // 标记所有选项
            els.quizOptions.querySelectorAll('.quiz-option').forEach(opt => {
                opt.classList.add('disabled');
                if (opt.dataset.meaning === w.meaning) {
                    opt.classList.add('correct');
                }
            });

            if (isCorrect) {
                quizCorrect++;
                els.quizFeedback.textContent = '✅ 回答正确！';
                els.quizFeedback.className = 'quiz-feedback correct';
                el.classList.add('correct');
            } else {
                quizWrong++;
                els.quizFeedback.textContent = `❌ 正确答案：${w.meaning}`;
                els.quizFeedback.className = 'quiz-feedback wrong';
                el.classList.add('wrong');
            }
            els.quizCorrectEl.textContent = quizCorrect;
            els.quizWrongEl.textContent = quizWrong;
            els.quizNext.disabled = false;
        });
    });
}

function showQuizResult() {
    const total = quizQuestions.length;
    const score = total > 0 ? Math.round(quizCorrect / total * 100) : 0;
    let emoji = '😢';
    if (score >= 90) emoji = '🏆';
    else if (score >= 70) emoji = '🌟';
    else if (score >= 50) emoji = '👍';

    els.quizQuestion.textContent = `${emoji} 测验结束！`;
    els.quizOptions.innerHTML = `
        <div style="grid-column:1/-1; text-align:center; padding:20px;">
            <div style="font-size:3rem; font-weight:700; color:var(--primary);">${score}分</div>
            <div style="margin-top:8px; color:var(--text-light);">
                ✅ 正确 ${quizCorrect} 题 &nbsp;·&nbsp; ❌ 错误 ${quizWrong} 题
            </div>
        </div>
    `;
    els.quizFeedback.textContent = '';
    els.quizNext.disabled = true;
}

els.quizNext.addEventListener('click', () => {
    quizIndex++;
    showQuizQuestion();
});

els.quizRestart.addEventListener('click', initQuiz);

// ============================================================
//  重置进度
// ============================================================
els.resetProgress.addEventListener('click', () => {
    if (confirm('确定要重置所有学习进度吗？')) {
        progress = {};
        knownWords.clear();
        saveProgress();
        updateProgress();
        renderBrowse(VOCAB_DATA);
    }
});

// ============================================================
//  初始化筛选下拉 & 启动
// ============================================================
function initFilters() {
    els.categoryFilter.innerHTML = '<option value="all">全部类别</option>' +
        CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('');
}

function init() {
    initSpeech();
    loadProgress();
    initFilters();
    updateProgress();
    renderBrowse(VOCAB_DATA);
    initCard();
    // 延迟初始化测验，等用户切换到该标签
}

init();
