/* 
  Lumière Académie | script.js
  Logic for 3D Flashcard study system with Focus Mode.
  Optimized for multi-definition JSON schema.
*/

let allFlashcards = [];
let currentFlashcardIndex = 0;
let filteredFlashcards = [];
let currentFilter = 'all';
let currentCategory = 'all';
let learnedTerms = JSON.parse(localStorage.getItem('learnedTerms')) || [];
const RECIENTES = '__recientes';
let reverseMode = localStorage.getItem('modoInverso') === '1';

function updateReverseButton() {
    const btn = document.getElementById('reverseToggle');
    if (!btn) return;
    btn.classList.toggle('active', reverseMode);
    btn.setAttribute('aria-pressed', reverseMode ? 'true' : 'false');
    btn.title = reverseMode ? 'Volver a francés → español' : 'Cambiar a español → francés';
}

function toggleReverse() {
    reverseMode = !reverseMode;
    localStorage.setItem('modoInverso', reverseMode ? '1' : '0');
    updateReverseButton();
    showCard();
}

// Recordar dónde quedó (tarjeta, tema y filtro) entre visitas
let estadoGuardado = null;
try { estadoGuardado = JSON.parse(localStorage.getItem('estadoEstudio')); } catch (e) { estadoGuardado = null; }
if (estadoGuardado) {
    if (['all', 'pending', 'learned'].includes(estadoGuardado.filter)) currentFilter = estadoGuardado.filter;
    if (typeof estadoGuardado.category === 'string') currentCategory = estadoGuardado.category;
}

function guardarEstado() {
    const card = filteredFlashcards[currentFlashcardIndex];
    localStorage.setItem('estadoEstudio', JSON.stringify({
        filter: currentFilter,
        category: currentCategory,
        term: card ? card["Término en francés"] : null
    }));
}

// Convierte un texto en algo seguro para mostrar dentro de la página
function esc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

document.addEventListener('DOMContentLoaded', () => {
    const searchInput = document.getElementById('searchInput');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    const themeToggle = document.getElementById('themeToggle');

    // Inicializar Tema: lo que eligió la persona; si no eligió, el del celular o computador
    const systemLight = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
    const applyTheme = (theme) => {
        document.documentElement.setAttribute('data-theme', theme);
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', theme === 'light' ? '#fdf8fd' : '#121318');
    };
    const savedTheme = localStorage.getItem('theme');
    applyTheme(savedTheme || (systemLight && systemLight.matches ? 'light' : 'dark'));
    if (systemLight && systemLight.addEventListener) {
        systemLight.addEventListener('change', (e) => {
            if (!localStorage.getItem('theme')) applyTheme(e.matches ? 'light' : 'dark');
        });
    }

    themeToggle.addEventListener('click', () => {
        const isLight = document.documentElement.getAttribute('data-theme') === 'light';
        const newTheme = isLight ? 'dark' : 'light';
        applyTheme(newTheme);
        localStorage.setItem('theme', newTheme);
    });

    searchInput.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        clearSearchBtn.style.display = query ? 'flex' : 'none';
        applyFilter();
        
        // Salir de modo foco al buscar
        document.querySelector('.header').classList.remove('focus-mode');
    });

    clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        clearSearchBtn.style.display = 'none';
        applyFilter();
        document.querySelector('.header').classList.remove('focus-mode');
        searchInput.focus();
    });

    async function init() {
        try {
            const response = await fetch('vocabulario.json', { cache: 'no-cache' });
            if (!response.ok) throw new Error('Network response was not ok');
            const data = await response.json();
            
            // Validar que sea un array
            allFlashcards = (Array.isArray(data) ? data : []).sort((a, b) => 
                a["Término en francés"].localeCompare(b["Término en francés"])
            );
            
            populateCategorySelect();
            setFilter(currentFilter, false);
            applyFilter(estadoGuardado && estadoGuardado.term);
            initSwipe();
            updateReverseButton();
            lucide.createIcons(); // Inicializar iconos Lucide
        } catch (error) {
            console.error('Error cargando vocabulario:', error);
            document.getElementById('flashcard').innerHTML = `<p class="no-data">Error al cargar datos.<br><small style="opacity:0.5">${esc(error.message)}</small></p>`;
        }
    }

    init();
    lucide.createIcons(); // Carga iconos estáticos del index
});

function populateCategorySelect() {
    const select = document.getElementById('categorySelect');
    if (!select) return;

    const catCounts = {};
    allFlashcards.forEach(card => {
        const cat = card["categoría"] || 'General';
        catCounts[cat] = (catCounts[cat] || 0) + 1;
    });

    const sortedCats = Object.keys(catCounts).sort((a, b) => a.localeCompare(b, 'es'));

    let html = `<option value="all">Todos los temas (${allFlashcards.length})</option>`;
    const conFecha = allFlashcards.filter(card => card.fecha).length;
    if (conFecha > 0) {
        html += `<option value="${RECIENTES}">Recientes, la más nueva primero (${conFecha})</option>`;
    }
    sortedCats.forEach(cat => {
        html += `<option value="${esc(cat)}">${esc(cat)} (${catCounts[cat]})</option>`;
    });

    select.innerHTML = html;
    select.value = currentCategory;
    if (select.value !== currentCategory) {
        // El tema guardado ya no existe
        currentCategory = 'all';
        select.value = 'all';
    }
}

function onCategoryChange(cat) {
    currentCategory = cat;
    applyFilter();
    document.querySelector('.header')?.classList.remove('focus-mode');
}

function applyFilter(termToKeep = null) {
    const query = (document.getElementById('searchInput')?.value || '').toLowerCase().trim();
    
    filteredFlashcards = allFlashcards.filter(card => {
        const termFr = (card["Término en francés"] || '').toLowerCase();
        
        // Buscar en el término principal y en todas las definiciones
        const definitionsMatch = card.definiciones ? card.definiciones.some(d => 
            (d["Término en español"] || '').toLowerCase().includes(query) ||
            (d["Ejemplo en francés"] || '').toLowerCase().includes(query) ||
            (d["Ejemplo en español"] || '').toLowerCase().includes(query)
        ) : false;

        const matchesSearch = !query || termFr.includes(query) || definitionsMatch;
        const matchesCategory = (currentCategory === 'all') ||
            (currentCategory === RECIENTES ? Boolean(card.fecha) : card["categoría"] === currentCategory);

        const isLearned = learnedTerms.includes(card["Término en francés"]);
        let matchesStatus = true;
        if (currentFilter === 'pending') {
            matchesStatus = !isLearned;
        } else if (currentFilter === 'learned') {
            matchesStatus = isLearned;
        }

        return matchesSearch && matchesCategory && matchesStatus;
    });

    if (query) {
        // Primero las que coinciden por la palabra en francés, luego por el significado, luego por los ejemplos
        const rank = (card) => {
            const fr = (card["Término en francés"] || '').toLowerCase();
            if (fr === query) return 0;
            if (fr.startsWith(query)) return 1;
            if (fr.includes(query)) return 2;
            const es = (card.definiciones || []).some(d => (d["Término en español"] || '').toLowerCase().includes(query));
            return es ? 3 : 4;
        };
        filteredFlashcards = filteredFlashcards
            .map((card, i) => ({ card, i, r: rank(card) }))
            .sort((a, b) => a.r - b.r || a.i - b.i)
            .map(x => x.card);
    } else if (currentCategory === RECIENTES) {
        // La más nueva primero; mismo día en orden alfabético
        filteredFlashcards.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') ||
            a["Término en francés"].localeCompare(b["Término en francés"]));
    }

    const keepIndex = termToKeep ? filteredFlashcards.findIndex(card => card["Término en francés"] === termToKeep) : -1;
    currentFlashcardIndex = keepIndex >= 0 ? keepIndex : 0;
    updateCounter();
    showCard();
}

function setFilter(filter, refresh = true) {
    currentFilter = filter;
    document.querySelectorAll('.filter-btn').forEach(btn => {
        const isActive = btn.id === `filter-${filter}`;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
    if (refresh) applyFilter();
}

// Deslizar el dedo a la izquierda o derecha para cambiar de tarjeta
let swipeJustHappened = false;
function initSwipe() {
    const wrapper = document.getElementById('flashcardWrapper');
    if (!wrapper) return;
    let startX = 0, startY = 0, tracking = false;
    wrapper.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) { tracking = false; return; }
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        tracking = true;
    }, { passive: true });
    wrapper.addEventListener('touchend', (e) => {
        if (!tracking) return;
        tracking = false;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = e.changedTouches[0].clientY - startY;
        // Solo cuenta un gesto claramente horizontal (no el desplazamiento vertical)
        if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        swipeJustHappened = true;
        setTimeout(() => { swipeJustHappened = false; }, 400);
        if (dx < 0) nextCard(); else prevCard();
    }, { passive: true });
}

function flipCard() {
    if (swipeJustHappened) return;
    const card = document.getElementById('flashcard');
    if (!card) return;
    card.classList.toggle('flipped');
    
    // Activar Modo Foco al interactuar
    if (filteredFlashcards.length > 0) {
        document.querySelector('.header').classList.add('focus-mode');
    }
}

function showCard() {
    const front = document.getElementById('flashcardFront');
    const back = document.getElementById('flashcardBack');
    const cardElement = document.getElementById('flashcard');
    
    if (!front || !back || !cardElement) return;

    // Resetear rotación
    cardElement.classList.remove('flipped');

    if (filteredFlashcards.length === 0) {
        front.innerHTML = `
            <div class="no-data">
                <i data-lucide="search-x" style="width:42px;height:42px;margin-bottom:12px;opacity:0.5;"></i>
                <p>No se encontraron palabras con los filtros actuales.</p>
            </div>
        `;
        back.style.display = 'none';
        lucide.createIcons();
        updateCounter();
        guardarEstado();
        return;
    }

    back.style.display = 'flex';
    const card = filteredFlashcards[currentFlashcardIndex];
    const isLearned = learnedTerms.includes(card["Término en francés"]);
    const cardCat = card["categoría"] || card["categoria"] || 'General';
    const cardReg = card["Registro"] || 'Estándar';
    const regClass = cardReg.toLowerCase() === 'formal' ? 'badge-formal' : (cardReg.toLowerCase() === 'familiar' ? 'badge-familiar' : 'badge-estandar');
    const cleanWord = esc(card["Término en francés"] || '');

    // Equalizer animado HTML
    const equalizerHtml = `
        <span class="audio-equalizer" aria-hidden="true">
            <span></span><span></span><span></span><span></span>
        </span>
    `;

    // Significados en español (sin la aclaración entre paréntesis) para el modo inverso
    const spanishMeanings = (card.definiciones || []).map(d => (d["Término en español"] || '').replace(/\s*\(.*?\)\s*$/, '').trim()).filter(Boolean);

    // CARA FRONTAL
    if (reverseMode) {
        front.innerHTML = `
        <div class="flashcard-header">
            <div class="flashcard-badges">
                <span class="card-category-badge">
                    <i data-lucide="bookmark" style="width:13px;height:13px;"></i>
                    <span>${esc(cardCat)}</span>
                </span>
                ${cardReg ? `<span class="card-register-badge ${regClass}">${esc(cardReg)}</span>` : ''}
            </div>
        </div>
        <div class="word-fr-container">
            <div class="reverse-label">¿Cómo se dice en francés?</div>
            <h1 class="word-fr word-es-front">${spanishMeanings.map(esc).join('<br>')}</h1>
            <div class="card-hint-flip">
                <i data-lucide="rotate-cw" style="width:13px;height:13px;"></i>
                <span>Toca la tarjeta para ver la respuesta</span>
            </div>
        </div>
    `;
    } else front.innerHTML = `
        <div class="flashcard-header">
            <div class="flashcard-badges">
                <span class="card-category-badge">
                    <i data-lucide="bookmark" style="width:13px;height:13px;"></i>
                    <span>${esc(cardCat)}</span>
                </span>
                ${cardReg ? `<span class="card-register-badge ${regClass}">${esc(cardReg)}</span>` : ''}
            </div>
            <div class="flashcard-actions">
                <button class="card-action-btn speak-btn" onclick="event.stopPropagation(); speak(this.dataset.text, this)" data-text="${cleanWord}" title="Escuchar pronunciación" aria-label="Escuchar pronunciación">
                    <i data-lucide="volume-2" style="width:18px;height:18px;"></i>
                    ${equalizerHtml}
                </button>
                <button class="card-action-btn learned-toggle ${isLearned ? 'is-learned' : ''}" 
                        onclick="event.stopPropagation(); toggleLearned(this.dataset.text)" data-text="${cleanWord}" title="${isLearned ? 'Aprendida' : 'Marcar como aprendida'}" aria-label="${isLearned ? 'Quitar de aprendidas' : 'Marcar como aprendida'}" aria-pressed="${isLearned}">
                    <i data-lucide="${isLearned ? 'check-circle' : 'circle'}" style="width:19px;height:19px;"></i>
                </button>
            </div>
        </div>
        <div class="word-fr-container">
            <h1 class="word-fr speakable" onclick="event.stopPropagation(); speak(this.dataset.text, this)" data-text="${cleanWord}">${cleanWord}</h1>
            <div class="card-hint-flip">
                <i data-lucide="rotate-cw" style="width:13px;height:13px;"></i>
                <span>Toca la tarjeta para voltear</span>
            </div>
        </div>
    `;

    // CARA POSTERIOR (Múltiples definiciones responsivas)
    let verbHtml = card.verbo_infinitivo ? ` <span class="word-infinitive-inline">(${esc(card.verbo_infinitivo)})</span>` : '';
    let contentHtml = `
        <div class="flashcard-header">
            <div class="flashcard-badges">
                <span class="card-category-badge subtle">
                    <i data-lucide="bookmark" style="width:12px;height:12px;"></i>
                    <span>${esc(cardCat)}</span>
                </span>
                ${cardReg ? `<span class="card-register-badge ${regClass}">${esc(cardReg)}</span>` : ''}
            </div>
            <div class="flashcard-actions">
                <button class="card-action-btn speak-btn" onclick="event.stopPropagation(); speak(this.dataset.text, this)" data-text="${cleanWord}" title="Escuchar pronunciación" aria-label="Escuchar pronunciación">
                    <i data-lucide="volume-2" style="width:18px;height:18px;"></i>
                    ${equalizerHtml}
                </button>
                <button class="card-action-btn learned-toggle ${isLearned ? 'is-learned' : ''}" 
                        onclick="event.stopPropagation(); toggleLearned(this.dataset.text)" data-text="${cleanWord}" title="${isLearned ? 'Aprendida' : 'Marcar como aprendida'}" aria-label="${isLearned ? 'Quitar de aprendidas' : 'Marcar como aprendida'}" aria-pressed="${isLearned}">
                    <i data-lucide="${isLearned ? 'check-circle' : 'circle'}" style="width:19px;height:19px;"></i>
                </button>
            </div>
        </div>
        <div class="word-fr-small" style="display:flex; justify-content:center; align-items:center; gap:8px;">
            <span class="speakable" onclick="event.stopPropagation(); speak(this.dataset.text, this)" data-text="${cleanWord}">${cleanWord}</span>${verbHtml}
        </div>`;

    if (card.definiciones && card.definiciones.length > 0) {
        contentHtml += card.definiciones.map(def => {
            const esTerm = def["Término en español"] || '';
            const frEx = esc(def["Ejemplo en francés"] || '');
            const esEx = def["Ejemplo en español"] || '';
            const match = esTerm.match(/^(.*?)\s*\((.*?)\)\s*$/);

            let esTermHtml = '';
            if (match) {
                esTermHtml = `
                    <div class="word-es">${esc(match[1].trim())}</div>
                    <div class="word-es-sub">(${esc(match[2].trim())})</div>
                `;
            } else {
                esTermHtml = `<div class="word-es">${esc(esTerm)}</div>`;
            }

            return `
                <div class="def-block">
                    <div class="es-container" style="text-align: center;">
                        ${esTermHtml}
                    </div>
                    ${def["Ejemplo en francés"] ? `
                    <div class="sentence-group">
                        <div class="sentence-fr-row speakable" onclick="event.stopPropagation(); speak(this.dataset.text, this)" data-text="${frEx}">
                            <i data-lucide="volume-2" class="sentence-audio-icon"></i>
                            <span>${frEx}</span>
                        </div>
                        ${esEx ? `<div class="sentence-es">${esc(esEx)}</div>` : ''}
                    </div>` : ''}
                </div>
            `;
        }).join('');
    }

    back.innerHTML = `<div class="card-content">${contentHtml}</div>`;
    lucide.createIcons();

    // Animación de entrada suave
    cardElement.style.animation = 'none';
    cardElement.offsetHeight; /* Trigger reflow */
    cardElement.style.animation = 'slideIn 0.3s ease-out';

    updateCounter();
    guardarEstado();
}

function nextCard() {
    if (filteredFlashcards.length === 0) return;
    currentFlashcardIndex = (currentFlashcardIndex + 1) % filteredFlashcards.length;
    showCard();
}

function prevCard() {
    if (filteredFlashcards.length === 0) return;
    currentFlashcardIndex = (currentFlashcardIndex - 1 + filteredFlashcards.length) % filteredFlashcards.length;
    showCard();
}

function randomCard() {
    if (filteredFlashcards.length === 0) return;
    currentFlashcardIndex = Math.floor(Math.random() * filteredFlashcards.length);
    showCard();
}

function updateCounter() {
    const counter = document.getElementById('cardCounter');
    if (!counter) return;
    if (filteredFlashcards.length === 0) {
        counter.textContent = '0 / 0';
    } else {
        counter.textContent = `${currentFlashcardIndex + 1} / ${filteredFlashcards.length}`;
    }
}

function toggleLearned(term) {
    if (learnedTerms.includes(term)) {
        learnedTerms = learnedTerms.filter(t => t !== term);
    } else {
        learnedTerms.push(term);
        if (navigator.vibrate) navigator.vibrate([10, 30, 10]);
    }
    localStorage.setItem('learnedTerms', JSON.stringify(learnedTerms));
    showCard();
}

function speak(text, triggerEl = null) {
    if (!('speechSynthesis' in window)) return;

    window.speechSynthesis.cancel();
    document.querySelectorAll('.is-speaking').forEach(el => el.classList.remove('is-speaking'));

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'fr-FR';
    utterance.rate = 0.9;

    const targets = [];
    if (triggerEl) {
        targets.push(triggerEl);
    }

    // Si estamos pronunciando la palabra principal, iluminar botones y la palabra
    const currentCard = filteredFlashcards[currentFlashcardIndex];
    if (currentCard && text === currentCard["Término en francés"]) {
        const wordEl = document.querySelector('.word-fr');
        if (wordEl) targets.push(wordEl);
        document.querySelectorAll('.speak-btn').forEach(btn => targets.push(btn));
    }

    utterance.onstart = () => {
        targets.forEach(el => el && el.classList.add('is-speaking'));
    };

    const cleanup = () => {
        targets.forEach(el => el && el.classList.remove('is-speaking'));
    };

    utterance.onend = cleanup;
    utterance.onerror = cleanup;

    window.speechSynthesis.speak(utterance);
}

// Atajos de teclado para navegación rápida
document.addEventListener('keydown', (e) => {
    // No usar atajos mientras se escribe o se usa otro control (botón, lista)
    const active = document.activeElement;
    const cardEl = document.getElementById('flashcard');
    if (active && active !== cardEl && active.matches('input, textarea, select, button, [contenteditable]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // En la vista de estadísticas no hay tarjeta
    if (document.getElementById('studyContainer').style.display === 'none') return;

    switch (e.key) {
        case ' ':
        case 'Enter':
            e.preventDefault();
            flipCard();
            break;
        case 'ArrowRight':
            e.preventDefault();
            nextCard();
            break;
        case 'ArrowLeft':
            e.preventDefault();
            prevCard();
            break;
        case 's':
        case 'S':
            // En modo español → francés no pronunciar antes de voltear (sería decir la respuesta)
            if (reverseMode && !document.getElementById('flashcard').classList.contains('flipped')) break;
            if (filteredFlashcards.length > 0) {
                const card = filteredFlashcards[currentFlashcardIndex];
                speak(card["Término en francés"]);
            }
            break;
        case 'l':
        case 'L':
            if (filteredFlashcards.length > 0) {
                const card = filteredFlashcards[currentFlashcardIndex];
                toggleLearned(card["Término en francés"]);
            }
            break;
        case 'r':
        case 'R':
            randomCard();
            break;
    }
});

// ESTADÍSTICAS
function toggleView() {
    const study = document.getElementById('studyContainer');
    const stats = document.getElementById('statsContainer');
    const toggleBtn = document.getElementById('statsToggle');
    
    if (stats.style.display === 'none') {
        renderStats();
        study.style.display = 'none';
        stats.style.display = 'block';
        toggleBtn.innerHTML = '<i data-lucide="layout"></i>';
        toggleBtn.setAttribute('aria-label', 'Volver a las tarjetas');
        lucide.createIcons();
        document.querySelector('.header').classList.remove('focus-mode');
    } else {
        study.style.display = 'block';
        stats.style.display = 'none';
        toggleBtn.innerHTML = '<i data-lucide="bar-chart-3"></i>';
        toggleBtn.setAttribute('aria-label', 'Ver estadísticas');
        lucide.createIcons();
    }
}

function renderStats() {
    const total = allFlashcards.length;
    // Solo cuenta palabras que todavía existen en el vocabulario
    const existingTerms = new Set(allFlashcards.map(card => card["Término en francés"]));
    const validLearned = learnedTerms.filter(t => existingTerms.has(t));
    const learned = validLearned.length;
    const percentage = total > 0 ? Math.round((learned / total) * 100) : 0;
    
    const categories = {};
    allFlashcards.forEach(card => {
        const cat = card.categoría || 'General';
        if (!categories[cat]) categories[cat] = { total: 0, learned: 0 };
        categories[cat].total++;
        if (learnedTerms.includes(card["Término en francés"])) {
            categories[cat].learned++;
        }
    });

    const statsView = document.getElementById('statsView');

    let categoriesHtml = '';
    const sortedCategories = Object.entries(categories).sort((a, b) => b[1].total - a[1].total);
    for (const [name, data] of sortedCategories) {
        const catPerc = Math.round((data.learned / data.total) * 100);
        categoriesHtml += `
            <div class="cat-item">
                <div class="cat-info">
                    <span>${esc(name)}</span>
                    <span>${data.learned}/${data.total} (${catPerc}%)</span>
                </div>
                <div class="bar-container">
                    <div class="bar-fill" style="width: ${catPerc}%"></div>
                </div>
            </div>
        `;
    }

    const recentTerms = validLearned.slice(-6).reverse();
    let recentHtml = recentTerms.map(t => `<span class="recent-tag">${esc(t)}</span>`).join('');

    statsView.innerHTML = `
        <div class="stats-grid" style="margin-top: 20px;">
            <div class="stat-card">
                <div class="stat-value">${total}</div>
                <div class="stat-label">Total Vocabulario</div>
            </div>
            <div class="stat-card">
                <div class="stat-value">${learned}</div>
                <div class="stat-label">Aprendidas</div>
            </div>
        </div>
        <div class="category-stats">
            <h3>Temas</h3>
            <div class="category-list">${categoriesHtml}</div>
        </div>
        ${recentTerms.length > 0 ? `<div class="recent-mastery"><div class="recent-list">${recentHtml}</div></div>` : ''}
    `;
}

// Permite instalar la app y usarla sin internet
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch(err => console.warn('Sin modo sin internet:', err));
    });
}
