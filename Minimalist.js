let currentEngine = SyncStorage.getItem('searchEngine', 'bing');
let searchHistory = SyncStorage.getItem('searchHistory', []);
let isDarkMode = SyncStorage.getItem('selectedTheme', 'default') === 'dark';
let customBackground = SyncStorage.getItem('customBackground', '');
let customLinks = SyncStorage.getItem('customLinks', []);
let expandDir = SyncStorage.getItem('expandDir', 'Expand');
let extensions = SyncStorage.getItem('extensions', []);
let loadedExtensions = [];
let enableExtensions = SyncStorage.getItem('enableExtensions', '1');

const ExtDB = (function() {
    const DB_NAME = 'MHEXP';
    const DB_VERSION = 1;
    const STORE_NAME = 'extensions';
    let db = null;

    function open() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);
            request.onupgradeneeded = (e) => {
                const d = e.target.result;
                if (!d.objectStoreNames.contains(STORE_NAME)) {
                    d.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            };
            request.onsuccess = (e) => { db = e.target.result; resolve(db); };
            request.onerror = (e) => reject(e.target.error);
        });
    }

    function ensureDB() {
        if (db) return Promise.resolve(db);
        return open();
    }

    async function saveExtension(id, metadata, files) {
        await ensureDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            store.put({ id, ...metadata, files, updatedAt: Date.now() });
            tx.oncomplete = () => resolve();
            tx.onerror = (e) => reject(e.target.error);
        });
    }

    async function getExtension(id) {
        await ensureDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.get(id);
            req.onsuccess = () => resolve(req.result);
            req.onerror = (e) => reject(e.target.error);
        });
    }

    async function getAllExtensions() {
        await ensureDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.getAll();
            req.onsuccess = () => resolve(req.result);
            req.onerror = (e) => reject(e.target.error);
        });
    }

    async function deleteExtension(id) {
        await ensureDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            store.delete(id);
            tx.oncomplete = () => resolve();
            tx.onerror = (e) => reject(e.target.error);
        });
    }

    return { saveExtension, getExtension, getAllExtensions, deleteExtension };
})();

const _extApi = (function() {
    const api = {
        showToast: function(msg) {
            if (typeof showToast === 'function') showToast(msg);
        },
        getSetting: function(key, defaultValue) {
            return SyncStorage.getItem(key, defaultValue);
        },
        setSetting: function(key, value) {
            SyncStorage.setItem(key, value);
        },
        addStyle: function(css) {
            const style = document.createElement('style');
            style.textContent = css;
            style.setAttribute('data-ext-css', '1');
            document.head.appendChild(style);
            return style;
        },
        addElement: function(html) {
            const div = document.createElement('div');
            div.appendChild(parseHtmlToFragment(html));
            document.body.appendChild(div);
            return div;
        },
        createButton: function(text, config) {
            config = config || {};
            const btn = document.createElement('button');
            btn.textContent = text;
            btn.className = 'btn';
            if (config.variant === 'primary') btn.classList.add('btn-primary');
            else if (config.variant === 'secondary') btn.classList.add('btn-secondary');
            if (config.onClick) btn.addEventListener('click', config.onClick);
            if (config.id) btn.id = config.id;
            if (config.style) Object.assign(btn.style, config.style);
            return btn;
        },
        createToggle: function(config) {
            config = config || {};
            const label = document.createElement('label');
            label.className = 'toggle-switch';
            const input = document.createElement('input');
            input.type = 'checkbox';
            if (config.checked) input.checked = true;
            const span = document.createElement('span');
            span.className = 'toggle-slider';
            label.appendChild(input);
            label.appendChild(span);
            if (config.label) {
                const text = document.createElement('span');
                text.textContent = config.label;
                text.style.cssText = 'margin-left:8px;font-size:13px;vertical-align:middle;';
                label.appendChild(text);
            }
            if (config.onChange) {
                input.addEventListener('change', function() {
                    config.onChange(input.checked);
                });
            }
            return label;
        },
        createInput: function(placeholder, config) {
            config = config || {};
            const wrapper = document.createElement('div');
            wrapper.className = 'form-group';
            wrapper.style.marginBottom = '12px';
            const input = document.createElement('input');
            input.placeholder = placeholder || '';
            input.type = config.type || 'text';
            if (config.value) input.value = config.value;
            if (config.id) input.id = config.id;
            if (config.onChange) input.addEventListener('input', config.onChange);
            wrapper.appendChild(input);
            return wrapper;
        },
        createCard: function(config) {
            config = config || {};
            const card = document.createElement('div');
            card.className = 'extension-list-item';
            card.style.cssText = 'flex-direction:column;align-items:stretch;padding:14px 16px;';
            if (config.title) {
                const title = document.createElement('div');
                title.className = 'extension-name';
                title.textContent = config.title;
                card.appendChild(title);
            }
            if (config.content) {
                const body = document.createElement('div');
                body.className = 'extension-path';
                if (typeof config.content === 'string') body.textContent = config.content;
                else body.appendChild(config.content);
                card.appendChild(body);
            }
            if (config.id) card.id = config.id;
            return card;
        },
        getSearchEngine: function() {
            return currentEngine;
        },
        isDarkMode: function() {
            return isDarkMode;
        },
        getCurrentBackground: function() {
            return customBackground;
        },
        getSearchHistory: function() {
            return searchHistory;
        },
        translate: function(translations) {
            if (!translations || typeof translations !== 'object') return function() {};
            var observer = null;
            var titleObserver = null;
            var modalTitleObserver = null;
            var processed = new WeakSet();
            var originalTexts = new Map();
            var originalPlaceholders = new Map();
            var originalTitles = new Map();

            function translateText(text) {
                return translations[text] || text;
            }

            function walk(root) {
                if (!root) return;
                var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
                var node;
                var sortedKeys = Object.keys(translations).sort(function(a, b) { return b.length - a.length; });
                while (node = walker.nextNode()) {
                    if (processed.has(node)) continue;
                    var text = node.textContent.trim();
                    if (text && translations[text]) {
                        if (!originalTexts.has(node)) {
                            originalTexts.set(node, node.textContent);
                        }
                        node.textContent = node.textContent.replace(text, translations[text]);
                        processed.add(node);
                    } else {
                        for (var i = 0; i < sortedKeys.length; i++) {
                            var key = sortedKeys[i];
                            if (text.indexOf(key) !== -1) {
                                if (!originalTexts.has(node)) {
                                    originalTexts.set(node, node.textContent);
                                }
                                node.textContent = node.textContent.replace(key, translations[key]);
                                processed.add(node);
                                break;
                            }
                        }
                    }
                }
                var elements = root.querySelectorAll('input[placeholder], textarea[placeholder]');
                elements.forEach(function(el) {
                    var ph = el.getAttribute('placeholder');
                    if (ph && translations[ph]) {
                        if (!originalPlaceholders.has(el)) {
                            originalPlaceholders.set(el, ph);
                        }
                        el.setAttribute('placeholder', translations[ph]);
                    }
                });
            }

            var settingsMainTitle = document.getElementById('settingsMainTitle');
            if (settingsMainTitle) {
                titleObserver = new MutationObserver(function() {
                    var text = settingsMainTitle.textContent.trim();
                    if (translations[text]) {
                        if (!originalTitles.has(settingsMainTitle)) {
                            originalTitles.set(settingsMainTitle, settingsMainTitle.textContent);
                        }
                        settingsMainTitle.textContent = translations[text];
                    }
                });
                titleObserver.observe(settingsMainTitle, { childList: true, characterData: true, subtree: true });
            }

            var modalTitleEl = document.getElementById('modalTitle');
            if (modalTitleEl) {
                modalTitleObserver = new MutationObserver(function() {
                    var text = modalTitleEl.textContent.trim();
                    if (translations[text]) {
                        if (!originalTitles.has(modalTitleEl)) {
                            originalTitles.set(modalTitleEl, modalTitleEl.textContent);
                        }
                        modalTitleEl.textContent = translations[text];
                    }
                });
                modalTitleObserver.observe(modalTitleEl, { childList: true, characterData: true, subtree: true });
            }

            walk(document.body);
            observer = new MutationObserver(function(mutations) {
                mutations.forEach(function(m) {
                    m.addedNodes.forEach(function(n) {
                        if (n.nodeType === Node.ELEMENT_NODE) walk(n);
                    });
                });
            });
            observer.observe(document.body, { childList: true, subtree: true });

            return function() {
                if (observer) observer.disconnect();
                if (titleObserver) titleObserver.disconnect();
                if (modalTitleObserver) modalTitleObserver.disconnect();
                originalTexts.forEach(function(original, node) {
                    if (node.parentNode) node.textContent = original;
                });
                originalPlaceholders.forEach(function(original, el) {
                    el.setAttribute('placeholder', original);
                });
                originalTitles.forEach(function(original, el) {
                    el.textContent = original;
                });
                originalTexts.clear();
                originalPlaceholders.clear();
                originalTitles.clear();
                processed = new WeakSet();
            };
        }
    };
    Object.freeze(api);
    return api;
})();

function onCustomQuickEngineClick() {
    var customEngines = SyncStorage.getItem('customEngines', []);
    if (customEngines.length === 0) {
        var settingsBtn = document.getElementById('modernUiSettingsBtn');
        if(settingsBtn && !settingsBtn.classList.contains('expanded')) settingsBtn.click();
        setTimeout(function() {
            var sidebar = document.querySelector('.settings-sidebar ul');
            if(sidebar) {
                var engineLi = sidebar.querySelector('li[data-section="engine"]');
                if(engineLi) engineLi.click();
            }
            var customBtn = document.getElementById('customEngineBtn');
            if(customBtn) customBtn.click();
            var addBtn = document.getElementById('addCustomEngineBtn');
            if(addBtn) {
                var handler = function() {
                    setTimeout(function() {
                        var arr = SyncStorage.getItem('customEngines', []);
                        if(arr.length>0) {
                            SyncStorage.setItem('searchEngine','custom_0');
                            if(typeof setSearchEngine==='function') setSearchEngine('custom_0');
                            var settingsPanel = document.getElementById('modernUiSettingsBtn');
                            if(settingsPanel) settingsPanel.classList.remove('expanded');
                        }
                    }, 200);
                    addBtn.removeEventListener('click', handler);
                };
                addBtn.addEventListener('click', handler);
            }
        }, 200);
    } else {
        SyncStorage.setItem('searchEngine','custom_0');
        if(typeof setSearchEngine==='function') setSearchEngine('custom_0');
        var options = document.querySelectorAll('.search-option');
        options.forEach(function(opt){opt.classList.remove('active');});
        var customQuick = document.getElementById('customQuickEngine');
        if(customQuick) customQuick.classList.add('active');
    }}
document.addEventListener('DOMContentLoaded', function() {
        function updateThemeSelection() {
            var themeImgs = document.querySelectorAll('.theme-option[data-theme="default"], .theme-option[data-theme="dark"]');
            themeImgs.forEach(function(img) {
                img.classList.remove('selected');
                if ((isDarkMode && img.dataset.theme === 'dark') || (!isDarkMode && img.dataset.theme === 'default')) {
                    img.classList.add('selected');
                }
            });
        }
        function updateUiSelection() {
            var uiImgs = document.querySelectorAll('.theme-option[data-theme="classic"], .theme-option[data-theme="modern"]');
            var isModernUi = SyncStorage.getItem('modernUiEnabled', false);
            uiImgs.forEach(function(img) {
                img.classList.remove('selected');
                if ((isModernUi && img.dataset.theme === 'modern') || (!isModernUi && img.dataset.theme === 'classic')) {
                    img.classList.add('selected');
                }
            });
        }
        function setCookie(name, value, days) {
            var d = new Date();
            d.setTime(d.getTime() + (days*24*60*60*1000));
            document.cookie = name + "=" + value + ";expires=" + d.toUTCString() + ";path=/";
        }
        function getCookie(name) {
            var arr = document.cookie.match(new RegExp('(^| )'+name+'=([^;]+)'));
            return arr ? arr[2] : null;
        }
        updateThemeSelection();
        updateUiSelection();
        document.querySelectorAll('.theme-option').forEach(function(img) {
            img.onclick = function() {
                var theme = img.dataset.theme;
                if (theme === 'classic' || theme === 'modern') {
                    var isModernUi = (theme === 'modern');
                    SyncStorage.setItem('modernUiEnabled', isModernUi);
                    location.reload();
                } else if (theme === 'dark') {
                    if (!isDarkMode) {
                        toggleTheme();
                    }
                    updateThemeSelection();
                } else {
                    if (isDarkMode) {
                        toggleTheme();
                    }
                    updateThemeSelection();
                }
            };
        });
    if (isDarkMode) {
        document.body.classList.add('dark-mode');
    }
    const segGroup = document.getElementById('engineSegGroup');
    const customInputs = document.getElementById('customEngineInputs');
    const customList = document.getElementById('customEngineList');
    const customBtn = document.getElementById('customEngineBtn');
    const nameInput = document.getElementById('customEngineName');
    const urlInput = document.getElementById('customEngineUrl');
    const addBtn = document.getElementById('addCustomEngineBtn');
    if (!segGroup) return;
    function getCustomEngines() {
        try {
            return SyncStorage.getItem('customEngines', []);
        } catch { return []; }
    }
    function setCustomEngines(list) {
        SyncStorage.setItem('customEngines', list);
    }
    function renderCustomList() {
        const list = getCustomEngines();
        customList.innerHTML = '';
        list.forEach((item, idx) => {
            const div = document.createElement('div');
            div.className = 'custom-engine-item';
            const nameSpan = document.createElement('span');
            nameSpan.className = 'custom-engine-name';
            nameSpan.textContent = item.name == null ? '' : item.name;
            const urlSpan = document.createElement('span');
            urlSpan.className = 'custom-engine-url';
            urlSpan.textContent = item.url == null ? '' : item.url;
            div.appendChild(nameSpan);
            div.appendChild(urlSpan);
            const del = document.createElement('button');
            del.className = 'custom-engine-delete';
            del.textContent = '删除';
            del.onclick = function() {
                const arr = getCustomEngines();
                arr.splice(idx,1);
                setCustomEngines(arr);
                renderCustomList();
                if(SyncStorage.getItem('searchEngine') === 'custom_'+idx) {
                    SyncStorage.setItem('searchEngine','bing');
                    if(typeof setSearchEngine==='function') setSearchEngine('bing');
                    Array.from(segGroup.children).forEach(b=>b.classList.remove('active'));
                    segGroup.querySelector('[data-engine="bing"]').classList.add('active');
                }
            };
            div.appendChild(del);
            div.onclick = function(e) {
                if(e.target!==del) {
                    Array.from(segGroup.children).forEach(b=>b.classList.remove('active'));
                    customBtn.classList.add('active');
                    SyncStorage.setItem('searchEngine','custom_'+idx);
                    if(typeof setSearchEngine==='function') setSearchEngine('custom_'+idx);
                }
            };
            customList.appendChild(div);
        });
    }
    let current = SyncStorage.getItem('searchEngine', 'bing');
    Array.from(segGroup.children).forEach(btn => {
        btn.classList.remove('active');
        if (btn.dataset.engine === current) btn.classList.add('active');
    });
    if(current.startsWith('custom_')) customBtn.classList.add('active');
    Array.from(segGroup.children).forEach(btn => {
        btn.addEventListener('click', function() {
            Array.from(segGroup.children).forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            SyncStorage.setItem('searchEngine', btn.dataset.engine);
            if(btn.dataset.engine==='custom') {
                customInputs.style.display='block';
            } else {
                customInputs.style.display='none';
            }
            if(typeof setSearchEngine==='function') setSearchEngine(btn.dataset.engine);
        });
    });
    if(current.startsWith('custom_')) customInputs.style.display='block';
    else customInputs.style.display='none';
    if(addBtn) addBtn.onclick = function() {
        const name = nameInput.value.trim();
        const url = urlInput.value.trim();
        if(!name||!url) { alert('请填写名称和地址'); return; }
        let arr = getCustomEngines();
        arr.push({name,url});
        setCustomEngines(arr);
        renderCustomList();
        nameInput.value = '';
        urlInput.value = '';
    };
    renderCustomList();
});
document.addEventListener('DOMContentLoaded', function() {
    function setDevOptionVisible(visible) {
        var sidebar = document.querySelector('.settings-sidebar ul');
        var devLi = sidebar ? sidebar.querySelector('li[data-section="kfzxx"]') : null;
        if (devLi) devLi.style.display = visible ? '' : 'none';
    }
    function setCookie(name, value, days) {
        var d = new Date();
        d.setTime(d.getTime() + (days*24*60*60*1000));
        document.cookie = name + "=" + value + ";expires=" + d.toUTCString() + ";path=/";
    }
    function getCookie(name) {
        var arr = document.cookie.match(new RegExp('(^| )'+name+'=([^;]+)'));
        return arr ? arr[2] : null;
    }
    if (getCookie('devOption') !== '1') setDevOptionVisible(false);
    else setDevOptionVisible(true);
    var aboutSection = document.querySelector('.modal-body.settings-section[data-section="about"]');
    if (aboutSection) {
        var versionLabel = Array.from(aboutSection.querySelectorAll('label')).find(lab => /\d+\.\d+/.test(lab.textContent));
        if (versionLabel) {
            let clickCount = 0;
            versionLabel.addEventListener('click', function() {
                clickCount++;
                if (clickCount >= 7) {
                    setDevOptionVisible(true);
                    setCookie('devOption', '1', 365);
                }
                setTimeout(() => { clickCount = 0; }, 1500);
            });
        }
    }
});
document.addEventListener('DOMContentLoaded', function() {
    const systemThemeBtn = document.getElementById('systemThemeBtn');
    if (systemThemeBtn) {
        systemThemeBtn.addEventListener('click', function() {
            systemThemeBtn.classList.toggle('active');
        });
    }
});
document.addEventListener('DOMContentLoaded', function() {
    const sidebar = document.querySelector('.settings-sidebar');
    const sections = document.querySelectorAll('.settings-section');
    const mainTitle = document.getElementById('settingsMainTitle');
    const sectionTitles = {
        general: '综合设置',
        engine: '搜索引擎',
        nav: '快捷导航',
        cgsz: '常规设置',
        appearance: '主题设置',
        qtapp: '其他项目',
        sygxing: '首页更新',
        about: '关于首页',
        kfzxx: '开发者选项',
        expand: '管理扩展'
    };
    if (sidebar) {
        sidebar.addEventListener('click', function(e) {
            if (e.target.tagName === 'LI') {
                sidebar.querySelectorAll('li').forEach(li => li.classList.remove('active'));
                e.target.classList.add('active');
                const section = e.target.getAttribute('data-section');
                sections.forEach(sec => {
                    if (sec.getAttribute('data-section') === section) {
                        sec.style.display = '';
                    } else {
                        sec.style.display = 'none';
                    }
                });
                if (mainTitle && sectionTitles[section]) {
                    mainTitle.textContent = sectionTitles[section];
                }
                if (section === 'expand') {
                    const expandDirInput = document.getElementById('expandDirInput');
                    if (expandDirInput) {
                        expandDirInput.value = expandDir;
                    }
                }
                if (section === 'sygxing') {
                    if (latestRelease) {
                        renderUpdateInfo(latestRelease, compareVersion(latestRelease.tag_name || latestRelease.name, CURRENT_VERSION));
                    } else if (!updateChecked) {
                        fetchLatestRelease();
                    }
                }
            }
        });
    }
});

const engineNames = {
    'bing': '必应',
    'baidu': '百度',
    'google': 'Google',
    'duckduckgo': 'DuckDuckGo',
    'github': 'GitHub'
};
function getCustomEngines() {
    try { return SyncStorage.getItem('customEngines', []); } catch { return []; }
}

function updateRealTime() {
    const now = new Date();
    const timeString = now.toLocaleTimeString('zh-CN');
    const el = document.getElementById('realTime');
    if (el) el.textContent = timeString;
}

function updatePlaceholder() {
    const input = document.getElementById('searchInput');
    if (!input) return;
    let engineName = engineNames[currentEngine];
    if(!engineName && currentEngine.startsWith('custom_')) {
        const idx = parseInt(currentEngine.replace('custom_',''));
        const arr = getCustomEngines();
        if(arr[idx]) engineName = arr[idx].name;
    }
    input.placeholder = `在${engineName||'搜索引擎'}中搜索...`;
}

function escapeHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function parseHtmlToFragment(html) {
    const doc = new DOMParser().parseFromString(String(html == null ? '' : html), 'text/html');
    const frag = document.createDocumentFragment();
    const body = doc.body;
    while (body.firstChild) frag.appendChild(body.firstChild);
    return frag;
}

function safeUrl(url) {
    const raw = String(url == null ? '' : url).trim();
    if (/^(https?|ftp|mailto|tel):/i.test(raw) || /^(\/|\.\/|\.\.\/|#|\?)/.test(raw)) {
        return raw;
    }
    if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(raw)) {
        return 'mailto:' + raw;
    }
    return raw ? 'https://' + raw : '#';
}

function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('visible');

    setTimeout(() => {
        toast.classList.remove('visible');
    }, 2000);
}

let updateNoticeTimer = null;
function showUpdateNotice(title, message, url) {
    const notice = document.getElementById('updateNotice');
    if (!notice) return;
    notice.querySelector('.update-notice-title').textContent = title;
    notice.querySelector('.update-notice-msg').textContent = message;
    const btn = notice.querySelector('.update-notice-btn');
    if (url) {
        btn.href = url;
        btn.target = '_blank';
        btn.style.display = '';
    } else {
        btn.style.display = 'none';
    }
    notice.classList.add('visible');
    clearTimeout(updateNoticeTimer);
    updateNoticeTimer = setTimeout(() => {
        notice.classList.remove('visible');
    }, 6000);
    notice.querySelector('.update-notice-close').onclick = function(e) {
        e.stopPropagation();
        notice.classList.remove('visible');
        clearTimeout(updateNoticeTimer);
    };
}

function populateQuickNav() {
    const navList = document.getElementById('quickNavLinks');
    if (!navList) return;
    navList.innerHTML = '';

    if (customLinks.length === 0) {
        const emptyLi = document.createElement('li');
        emptyLi.className = 'nav-empty';
        emptyLi.id = 'navEmptyMessage';
        emptyLi.textContent = '无快捷导航，请点击“添加”按钮添加。';
        navList.appendChild(emptyLi);
        return;
    }

    customLinks.forEach((link, index) => {
        const listItem = document.createElement('li');
        listItem.className = 'nav-link';

        const anchor = document.createElement('a');
        anchor.href = safeUrl(link.url);
        anchor.target = "_blank";
        anchor.textContent = link.name;

        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'link-actions';

        const editBtn = document.createElement('button');
        editBtn.className = 'edit-link-btn';
        editBtn.title = '编辑';
        editBtn.innerHTML = '<i class="fas fa-edit"></i>';
        editBtn.onclick = () => openEditModal(index);

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'delete-link-btn';
        deleteBtn.title = '删除';
        deleteBtn.innerHTML = '<i class="fas fa-trash"></i>';
        deleteBtn.onclick = () => removeLink(index);

        actionsDiv.appendChild(editBtn);
        actionsDiv.appendChild(deleteBtn);

        listItem.appendChild(anchor);
        listItem.appendChild(actionsDiv);

        navList.appendChild(listItem);
    });
}

function saveLinks() {
    SyncStorage.setItem('customLinks', customLinks);
    populateQuickNav();
}

function addLink(name, url) {
    customLinks.push({ name: name, url: url });
    saveLinks();
}

function updateLink(index, name, url) {
    if (index >= 0 && index < customLinks.length) {
        customLinks[index] = { name: name, url: url };
        saveLinks();
    }
}

function removeLink(index) {
    if (index >= 0 && index < customLinks.length) {
        customLinks.splice(index, 1);
        saveLinks();
        showToast('快捷导航已删除');
    }
}

let modal, modalTitle, linkForm, editIndexInput, linkNameInput, linkUrlInput;

function setModalOrigin(modalEl, btnEl) {
    if (!modalEl) return;
    const content = modalEl.querySelector('.modal-content');
    if (!content) return;
    content.style.transformOrigin = '50% 100%';
}

function playModalIn(triggerEl) {
    if (!modal) return;
    if (modal._closeHandler) {
        const c = modal.querySelector('.modal-content');
        if (c) c.removeEventListener('animationend', modal._closeHandler);
        modal._closeHandler = null;
    }
    delete modal.dataset.closing;
    modal.classList.remove('closing', 'show');
    if (modal.style.display !== 'block') {
        modal.style.display = 'block';
        void modal.offsetWidth;
    }
    const content = modal.querySelector('.modal-content');
    if (content) {
        content.getAnimations().forEach(a => a.cancel());
        void content.offsetWidth;
    }
    modal.classList.add('show');
}

function openAddModal(triggerEl) {
    if (!modal || !modalTitle || !linkForm || !editIndexInput) return;
    modalTitle.textContent = "添加快捷导航";
    linkForm.reset();
    editIndexInput.value = "";
    playModalIn(triggerEl);
}

function openEditModal(index, triggerEl) {
    const link = customLinks[index];
    if (link && modal && modalTitle && linkNameInput && linkUrlInput && editIndexInput) {
        modalTitle.textContent = "编辑快捷导航";
        linkNameInput.value = link.name;
        linkUrlInput.value = link.url;
        editIndexInput.value = index;
        playModalIn(triggerEl);
    }
}

function closeModal() {
    if (!modal) return;
    if (modal.style.display === 'none' || modal.style.display === '') return;
    if (modal.dataset.closing === '1') return;
    const content = modal.querySelector('.modal-content');
    if (!content) {
        modal.style.display = 'none';
        return;
    }
    modal.dataset.closing = '1';
    if (modal._closeHandler) {
        content.removeEventListener('animationend', modal._closeHandler);
        modal._closeHandler = null;
    }
    modal.classList.remove('show');
    void content.offsetWidth;
    modal.classList.add('closing');
    const finish = function() {
        if (modal._closeHandler) {
            content.removeEventListener('animationend', modal._closeHandler);
            modal._closeHandler = null;
        }
        modal.style.display = 'none';
        modal.classList.remove('closing');
        delete modal.dataset.closing;
    };
    modal._closeHandler = function(e) {
        if (e.target !== content) return;
        if (e.animationName !== 'linkModalOut') return;
        finish();
    };
    content.addEventListener('animationend', modal._closeHandler);
    setTimeout(function() {
        if (modal.dataset.closing !== '1') return;
        finish();
    }, 600);
}

function renderSearchHistory() {
    const historyContainer = document.getElementById('historyItems');
    const searchHistoryElem = document.getElementById('searchHistory');
    if (!historyContainer || !searchHistoryElem) return;

    if (searchHistory.length > 0) {
        historyContainer.innerHTML = '';
        searchHistory.slice().reverse().forEach(item => {
            const historyItem = document.createElement('div');
            historyItem.className = 'history-item';
            historyItem.textContent = item;
            historyItem.onclick = () => {
                const input = document.getElementById('searchInput');
                if (input) input.value = item;
                search();
            };
            historyContainer.appendChild(historyItem);
        });
        searchHistoryElem.classList.add('visible');
    } else {
        searchHistoryElem.classList.remove('visible');
    }
    const clearBtn = document.querySelector('.clear-history');
    if (clearBtn) {
        clearBtn.onclick = function(e) {
            e.stopPropagation();
            clearHistory();
        };
    }
}

function addToHistory(query) {
    searchHistory = searchHistory.filter(item => item !== query);
    searchHistory.push(query);
    if (searchHistory.length > 5) {
        searchHistory = searchHistory.slice(-5);
    }
    SyncStorage.setItem('searchHistory', searchHistory);
    renderSearchHistory();
}

function clearHistory() {
    searchHistory = [];
    SyncStorage.removeItem('searchHistory');
    renderSearchHistory();
    showToast('搜索历史已清空');
}

function search() {
    const input = document.getElementById('searchInput');
    const query = input ? input.value.trim() : '';
    if (query === '') {
        showToast('请输入搜索内容');
        return;
    }
    addToHistory(query);
    let searchUrl;
    if(currentEngine.startsWith('custom_')) {
        const idx = parseInt(currentEngine.replace('custom_',''));
        const arr = getCustomEngines();
        if(arr[idx] && arr[idx].url) {
            searchUrl = arr[idx].url.replace(/%s/g, encodeURIComponent(query));
        } else {
            searchUrl = `https://cn.bing.com/search?q=${encodeURIComponent(query)}`;
        }
    } else {
        switch (currentEngine) {
            case 'baidu':
                searchUrl = `https://www.baidu.com/s?wd=${encodeURIComponent(query)}`;
                break;
            case 'google':
                searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
                break;
            case 'duckduckgo':
                searchUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
                break;
            case 'github':
                searchUrl = `https://github.com/search?q=${encodeURIComponent(query)}`;
                break;
            default:
                searchUrl = `https://cn.bing.com/search?q=${encodeURIComponent(query)}`;
        }
    }
    window.location.href = searchUrl;
}

function setSearchEngine(engine, silent) {
    currentEngine = engine;
    const options = document.querySelectorAll('.search-option');
    options.forEach(option => option.classList.remove('active'));
    const target = document.querySelector(`.search-option[data-engine="${engine}"]`);
    if (target) target.classList.add('active');
    let engineName = engineNames[engine];
    if(!engineName && engine.startsWith('custom_')) {
        const idx = parseInt(engine.replace('custom_',''));
        let arr = [];
        try{arr=SyncStorage.getItem('customEngines',[]);}catch(e){}
        if(arr[idx]) engineName = arr[idx].name;
    }
    if (!silent) {
        showToast(`已切换到${engineName||'未知引擎'}搜索`);
    }
    updatePlaceholder();
}

function toggleTheme() {
    isDarkMode = !isDarkMode;
    document.body.classList.toggle('dark-mode');
    const icon = document.querySelector('.theme-toggle i');
    if (icon) {
        if (isDarkMode) {
            icon.classList.replace('fa-moon', 'fa-sun');
        } else {
            icon.classList.replace('fa-sun', 'fa-moon');
        }
    }
    SyncStorage.setItem('selectedTheme', isDarkMode ? 'dark' : 'default');
    
    if (window.updateModernUiBg) {
        window.updateModernUiBg();
    }
}
function applyCustomBackground(bg) {
  if (!bg) {
    document.body.style.background = '';
    document.documentElement.style.setProperty(
      '--bg-gradient',
      isDarkMode 
        ? 'linear-gradient(135deg, #1a202c 0%, #2d3748 100%)'
        : 'linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%)'
    );
    return;
  }
  if (bg.startsWith('#') || bg.startsWith('rgb')) {
    document.body.style.background = bg;
    document.documentElement.style.setProperty('--bg-gradient', bg);
  } else if (bg.startsWith('http')) {
    document.body.style.background = `url(${bg}) center/cover no-repeat`;
    document.documentElement.style.setProperty('--bg-gradient', `url(${bg})`);
  } else {
    document.body.style.background = bg;
    document.documentElement.style.setProperty('--bg-gradient', bg);
  }
}

document.addEventListener('DOMContentLoaded', () => {
    const homeOptions = document.querySelectorAll('.search-option');
    if (homeOptions.length > 0) {
        homeOptions.forEach(opt => {
            opt.classList.remove('active');
            if (opt.dataset.engine === currentEngine) opt.classList.add('active');
            opt.onclick = function() {
                homeOptions.forEach(o => o.classList.remove('active'));
                opt.classList.add('active');
                SyncStorage.setItem('searchEngine', opt.dataset.engine);
                setSearchEngine(opt.dataset.engine);
            };
        });
    }
    const themeToggle = document.querySelector('.theme-toggle');
    if (themeToggle) {
        themeToggle.onclick = function() {
            toggleTheme();
        };
        const icon = themeToggle.querySelector('i');
        if (isDarkMode) {
            if (icon && icon.classList.contains('fa-moon')) icon.classList.replace('fa-moon', 'fa-sun');
        } else {
            if (icon && icon.classList.contains('fa-sun')) icon.classList.replace('fa-sun', 'fa-moon');
        }
    }
    const searchBtn = document.querySelector('.search-button');
    if (searchBtn) {
        searchBtn.onclick = function() { search(); };
    }
    setSearchEngine(currentEngine, true);
    modal = document.getElementById("linkModal");
    modalTitle = document.getElementById("modalTitle");
    linkForm = document.getElementById("linkForm");
    editIndexInput = document.getElementById("editIndex");
    linkNameInput = document.getElementById("linkName");
    linkUrlInput = document.getElementById("linkUrl");

    const addBtn = document.getElementById("addLinkBtn");
    const closeBtn = document.querySelector("#linkModal .close");
    const cancelBtn = document.getElementById("cancelBtn");
    const saveBtn = document.getElementById("saveLinkBtn");
    const searchInput = document.getElementById('searchInput');

    if (addBtn) addBtn.onclick = () => openAddModal();
    if (closeBtn) closeBtn.onclick = closeModal;
    if (cancelBtn) cancelBtn.onclick = closeModal;

    window.onclick = function (event) {
        if (modal && event.target == modal) {
            closeModal();
        }
    };

    if (saveBtn) {
        saveBtn.onclick = function () {
            if (!linkForm) return;
            if (linkForm.checkValidity()) {
                const name = linkNameInput.value.trim();
                const url = linkUrlInput.value.trim();
                const index = editIndexInput.value;

                let fullUrl = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : 'https://' + url;

                if (index === "") {
                    if (customLinks.length >= 14) {
                        showToast('快捷栏最多只能添加14个');
                        return;
                    }
                    addLink(name, fullUrl);
                    showToast('快捷导航已添加');
                } else {
                    updateLink(parseInt(index), name, fullUrl);
                    showToast('快捷导航已更新');
                }
                closeModal();
            } else {
                linkForm.reportValidity();
            }
        };
    }

    if (searchInput) {
        searchInput.focus();
        searchInput.addEventListener('keypress', function (e) {
            if (e.key === 'Enter') {
                search();
            }
        });
    }

    renderSearchHistory();
    const clearBtn = document.querySelector('.clear-history');
    if (clearBtn) {
        clearBtn.onclick = function(e) {
            e.stopPropagation();
            clearHistory();
        };
    }
    updateRealTime();
    setInterval(updateRealTime, 1000);
    updatePlaceholder();
    populateQuickNav();
    const realTimeDiv = document.getElementById('realTime');
    const modernUiTime = document.getElementById('modernUiTime');
    const toggleShowCurrentTime = document.getElementById('toggleShowCurrentTime');
    if (toggleShowCurrentTime) {
        let showCurrentTime = SyncStorage.getItem('showCurrentTime', '1');
        if (showCurrentTime === null) showCurrentTime = '1';
        toggleShowCurrentTime.checked = showCurrentTime === '1';
        if (realTimeDiv) realTimeDiv.style.display = showCurrentTime === '1' ? '' : 'none';
        if (modernUiTime) modernUiTime.style.display = showCurrentTime === '1' ? '' : 'none';
        toggleShowCurrentTime.addEventListener('change', function() {
            SyncStorage.setItem('showCurrentTime', this.checked ? '1' : '0');
            if (realTimeDiv) realTimeDiv.style.display = this.checked ? '' : 'none';
            if (modernUiTime) modernUiTime.style.display = this.checked ? '' : 'none';
        });
    }

    const toggleShowTime = document.getElementById('toggleShowTime');
    let showTime = SyncStorage.getItem('showTimeOnHome', '1');
    if (showTime === null) showTime = '1';
    if (toggleShowTime) {
        toggleShowTime.checked = showTime === '1';
        toggleShowTime.addEventListener('change', function() {
            SyncStorage.setItem('showTimeOnHome', this.checked ? '1' : '0');
        });
    }

    const quickNavSection = document.querySelector('.nav-section');
    const toggleShowQuickNav = document.getElementById('toggleShowQuickNav');
    let showQuickNav = SyncStorage.getItem('showQuickNav', '1');
    if (showQuickNav === null) showQuickNav = '1';
    if (toggleShowQuickNav) {
        toggleShowQuickNav.checked = showQuickNav === '1';
        toggleShowQuickNav.addEventListener('change', function() {
            SyncStorage.setItem('showQuickNav', this.checked ? '1' : '0');
            if (quickNavSection) quickNavSection.style.display = this.checked ? '' : 'none';
        });
    }
    if (quickNavSection) quickNavSection.style.display = showQuickNav === '1' ? '' : 'none';

    const musicBtn = document.querySelector('.modern-ui-music-btn');
    const toggleShowMusic = document.getElementById('toggleShowMusic');
    let showMusic = SyncStorage.getItem('showMusic', '1');
    if (showMusic === null) showMusic = '1';
    if (toggleShowMusic) {
        toggleShowMusic.checked = showMusic === '1';
        toggleShowMusic.addEventListener('change', function() {
            SyncStorage.setItem('showMusic', this.checked ? '1' : '0');
            if (musicBtn) musicBtn.style.display = this.checked ? '' : 'none';
        });
    }
    if (musicBtn) musicBtn.style.display = showMusic === '1' ? '' : 'none';
    
const themeRadios = document.querySelectorAll('input[name="theme"]');
themeRadios.forEach(radio => {
  radio.checked = (radio.value === (isDarkMode ? 'dark' : 'light'));
});

const bgInput = document.getElementById('customBgInput');
if (bgInput) {
  bgInput.value = customBackground;
}
const applyBgBtn = document.getElementById('applyBgBtn');
if (applyBgBtn) {
  applyBgBtn.onclick = function() {
    const newBg = bgInput?.value.trim() || '';
    customBackground = newBg;
    SyncStorage.setItem('customBackground', customBackground);
    applyCustomBackground(customBackground);
    showToast('背景已更新');
  };
}
const resetBgBtn = document.getElementById('resetBgBtn');
if (resetBgBtn) {
  resetBgBtn.onclick = function() {
    customBackground = '';
    SyncStorage.removeItem('customBackground');
    if (bgInput) bgInput.value = '';
    applyCustomBackground('');
    showToast('已恢复默认背景');
  };
}

const settingsClose = document.querySelector('#settingsModal .close');
const settingsPanelClose = document.querySelector('#settingsModal .settings-close');
const settingsModal = document.getElementById('settingsModal');
const settingsPanelBtn = document.getElementById('modernUiSettingsBtn');
const settingsBtnTitle = settingsPanelBtn ? settingsPanelBtn.title : '';

var settingsAnimTimer = null;

function lockSettingsScroll() {
    if (!settingsPanelBtn) return;
    settingsPanelBtn.classList.add('animating');
    clearTimeout(settingsAnimTimer);
    settingsAnimTimer = setTimeout(function() {
        settingsPanelBtn.classList.remove('animating');
    }, 600);
}

function openSettingsPanel() {
    if (!settingsPanelBtn) return;
    lockSettingsScroll();
    settingsPanelBtn.classList.add('expanded');
    settingsPanelBtn.title = '';
    var sidebar = settingsModal ? settingsModal.querySelector('.settings-sidebar ul') : null;
    var current = sidebar ? (sidebar.querySelector('li[data-section="cgsz"]') || sidebar.querySelector('li.active') || sidebar.querySelector('li')) : null;
    requestAnimationFrame(function() {
        if (settingsPanelBtn && settingsPanelBtn.classList.contains('expanded') && current) current.click();
    });
}

function closeSettingsPanel() {
    if (!settingsPanelBtn) return;
    lockSettingsScroll();
    settingsPanelBtn.classList.remove('expanded');
    settingsPanelBtn.title = settingsBtnTitle;
}

function toggleSettingsPanel() {
    if (!settingsPanelBtn) return;
    if (settingsPanelBtn.classList.contains('expanded')) {
        closeSettingsPanel();
    } else {
        openSettingsPanel();
    }
}

if (settingsPanelBtn) settingsPanelBtn.addEventListener('click', function(e) {
    if (settingsPanelBtn.classList.contains('expanded')) {
        if (!e.target.closest('.btn-content')) closeSettingsPanel();
    } else {
        openSettingsPanel();
    }
});
if (settingsPanelClose) settingsPanelClose.addEventListener('click', function(e) {
    e.stopPropagation();
    closeSettingsPanel();
});
const settingsReloadBtn = document.getElementById('settingsReloadBtn');
if (settingsReloadBtn) settingsReloadBtn.addEventListener('click', function(e) {
    e.stopPropagation();
    location.reload();
});
const modernUiMusicBtn = document.getElementById('modernUiMusicBtn');
const musicClose = document.getElementById('musicClose');
const musicAdd = document.getElementById('musicAdd');
const musicBody = document.querySelector('.music-body');
let musicLoaded = false;
let musicDB = null;

function initMusicDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('MinimalistMusicDB', 1);
        request.onupgradeneeded = function(e) {
            const db = e.target.result;
            if (!db.objectStoreNames.contains('songs')) {
                db.createObjectStore('songs', { keyPath: 'id', autoIncrement: true });
            }
        };
        request.onsuccess = function(e) {
            musicDB = e.target.result;
            resolve(musicDB);
        };
        request.onerror = function(e) {
            reject(e.target.error);
        };
    });
}

function getAllSongs() {
    return new Promise((resolve, reject) => {
        if (!musicDB) {
            resolve([]);
            return;
        }
        const tx = musicDB.transaction('songs', 'readonly');
        const store = tx.objectStore('songs');
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function addSongToDB(song) {
    return new Promise((resolve, reject) => {
        if (!musicDB) {
            reject(new Error('DB not initialized'));
            return;
        }
        const tx = musicDB.transaction('songs', 'readwrite');
        const store = tx.objectStore('songs');
        const request = store.add(song);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function deleteSongFromDB(id) {
    return new Promise((resolve, reject) => {
        if (!musicDB) {
            reject(new Error('DB not initialized'));
            return;
        }
        const tx = musicDB.transaction('songs', 'readwrite');
        const store = tx.objectStore('songs');
        const request = store.delete(id);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

let cachedSongs = [];
let currentAudio = null;
let currentPlayingIndex = -1;
let isPlaying = false;

function playSong(index) {
    if (!cachedSongs[index]) return;
    
    if (currentAudio) {
        currentAudio.pause();
        currentAudio.src = '';
        currentAudio = null;
    }
    
    const song = cachedSongs[index];
    currentAudio = new Audio(song.data);
    currentAudio.play().catch(e => console.log('Play interrupted'));
    currentPlayingIndex = index;
    isPlaying = true;
    
    const playPauseBtn = document.getElementById('musicPlayPause');
    if (playPauseBtn) playPauseBtn.textContent = '⏸';
    
    const musicFooter = document.querySelector('.music-footer');
    if (musicFooter) musicFooter.classList.add('playing');
    
    currentAudio.ontimeupdate = function() {
        if (currentAudio && currentAudio.duration) {
            const progress = (currentAudio.currentTime / currentAudio.duration) * 100;
            const progressFill = document.querySelector('.music-progress-fill');
            if (progressFill) progressFill.style.width = progress + '%';
        }
    };
    
    currentAudio.onended = function() {
        const nextIndex = (currentPlayingIndex + 1) % cachedSongs.length;
        playSong(nextIndex);
    };
    
    document.querySelectorAll('.music-item').forEach((item, i) => {
        item.classList.toggle('playing', i === index);
    });
}

function togglePlayPause() {
    if (currentPlayingIndex === -1 && cachedSongs.length > 0) {
        playSong(0);
        return;
    }
    
    if (isPlaying && currentAudio) {
        currentAudio.pause();
        isPlaying = false;
        const playPauseBtn = document.getElementById('musicPlayPause');
        if (playPauseBtn) playPauseBtn.textContent = '▶';
    } else if (currentAudio) {
        currentAudio.play().catch(e => console.log('Play interrupted'));
        isPlaying = true;
        const playPauseBtn = document.getElementById('musicPlayPause');
        if (playPauseBtn) playPauseBtn.textContent = '⏸';
    }
}

function playPrev() {
    if (cachedSongs.length === 0) return;
    const prevIndex = currentPlayingIndex <= 0 ? cachedSongs.length - 1 : currentPlayingIndex - 1;
    playSong(prevIndex);
}

function playNext() {
    if (cachedSongs.length === 0) return;
    const nextIndex = (currentPlayingIndex + 1) % cachedSongs.length;
    playSong(nextIndex);
}

async function renderMusicList(forceAnimation = false) {
    if (!musicBody) return;
    
    try {
        const songs = cachedSongs.length > 0 ? cachedSongs : await getAllSongs();
        const needAnimation = forceAnimation || cachedSongs.length === 0;
        cachedSongs = songs;
        
        if (songs.length === 0) {
            musicBody.innerHTML = '<div class="music-empty">暂无音乐，请添加</div>';
            return;
        }

        musicBody.innerHTML = '';
        songs.forEach((song, index) => {
            const item = document.createElement('div');
            item.className = 'music-item' + (needAnimation ? ' slide-in' : '');
            item.dataset.index = index;
            if (needAnimation) item.style.animationDelay = (index * 0.08) + 's';

            const iconWrap = document.createElement('div');
            iconWrap.className = 'music-item-icon';
            if (song.icon) {
                const img = document.createElement('img');
                img.src = String(song.icon);
                img.addEventListener('error', function() {
                    this.parentElement.textContent = '♪';
                });
                iconWrap.appendChild(img);
            } else {
                iconWrap.textContent = '♪';
            }
            item.appendChild(iconWrap);

            const nameWrap = document.createElement('div');
            nameWrap.className = 'music-item-name';
            const titleWrapper = document.createElement('div');
            titleWrapper.className = 'music-title-wrapper';
            const titleText = document.createElement('div');
            titleText.className = 'music-title-text';
            titleText.textContent = song.name || '未知歌曲';
            titleWrapper.appendChild(titleText);
            nameWrap.appendChild(titleWrapper);
            item.appendChild(nameWrap);

            const delBtn = document.createElement('div');
            delBtn.className = 'music-item-delete';
            delBtn.dataset.index = index;
            const delIcon = document.createElement('i');
            delIcon.className = 'fas fa-trash-alt';
            delBtn.appendChild(delIcon);
            item.appendChild(delBtn);

            musicBody.appendChild(item);
        });
        
        document.querySelectorAll('.music-item-delete').forEach(btn => {
            btn.addEventListener('click', async function(e) {
                e.stopPropagation();
                const idx = parseInt(this.dataset.index);
                if (cachedSongs[idx]) {
                    if (currentPlayingIndex === idx && currentAudio) {
                        currentAudio.pause();
                        currentAudio = null;
                        isPlaying = false;
                        currentPlayingIndex = -1;
                        const playPauseBtn = document.getElementById('musicPlayPause');
                        if (playPauseBtn) playPauseBtn.textContent = '▶';
                    }
                    await deleteSongFromDB(cachedSongs[idx].id);
                    cachedSongs = [];
                    renderMusicList(true);
                }
            });
        });
        
        document.querySelectorAll('.music-item').forEach(item => {
            item.addEventListener('click', function() {
                const index = parseInt(this.dataset.index);
                playSong(index);
            });
        });
    } catch(e) {
        console.error('Failed to load music list:', e);
        musicBody.innerHTML = '<div class="music-empty">暂无音乐，请添加</div>';
    }
}

async function addMusicFile(file) {
    const reader = new FileReader();
    reader.onload = async function(e) {
        const songData = {
            name: file.name.replace(/\.[^/.]+$/, ''),
            icon: null,
            data: e.target.result,
            addedAt: Date.now()
        };
        
        try {
            await addSongToDB(songData);
            cachedSongs = [];
            renderMusicList(true);
        } catch(e) {
            console.error('Failed to add song:', e);
        }
    };
    reader.readAsDataURL(file);
}

if (modernUiMusicBtn) {
    const musicReady = initMusicDB().then(() => {
        return getAllSongs();
    }).then(songs => {
        cachedSongs = songs;
        if (songs.length > 0 || musicBody) renderMusicList();
    }).catch(e => {
        console.error('Failed to initialize music DB:', e);
    });

    modernUiMusicBtn.addEventListener('click', function(e) {
        if (modernUiMusicBtn.classList.contains('expanded')) {
            if (!e.target.closest('.btn-content')) {
                modernUiMusicBtn.classList.remove('expanded');
                modernUiMusicBtn.title = '';
            }
        } else {
            modernUiMusicBtn.classList.add('expanded');
            modernUiMusicBtn.title = '';
            if (cachedSongs.length === 0) {
                musicReady.then(() => {
                    if (modernUiMusicBtn.classList.contains('expanded') && cachedSongs.length === 0) {
                        renderMusicList();
                    }
                });
            }
        }
    });
}

if (musicAdd) {
    musicAdd.addEventListener('click', function(e) {
        e.stopPropagation();
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'audio/*';
        input.multiple = true;
        input.onchange = function(e) {
            const files = Array.from(e.target.files);
            files.forEach(file => addMusicFile(file));
        };
        input.click();
    });
}
if (musicClose) {
    musicClose.addEventListener('click', function(e) {
        e.stopPropagation();
        modernUiMusicBtn.classList.remove('expanded');
        modernUiMusicBtn.title = '';
    });
}

const musicPrev = document.getElementById('musicPrev');
const musicPlayPause = document.getElementById('musicPlayPause');
const musicNext = document.getElementById('musicNext');

if (musicPrev) {
    musicPrev.addEventListener('click', function(e) {
        e.stopPropagation();
        playPrev();
    });
}

if (musicPlayPause) {
    musicPlayPause.addEventListener('click', function(e) {
        e.stopPropagation();
        togglePlayPause();
    });
}

if (musicNext) {
    musicNext.addEventListener('click', function(e) {
        e.stopPropagation();
        playNext();
    });
}

const progressBar = document.querySelector('.music-progress-bar');
if (progressBar) {
    let isDragging = false;
    
    function updateProgress(e) {
        if (!currentAudio || !currentAudio.duration) return;
        
        const rect = progressBar.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const percent = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        currentAudio.currentTime = percent * currentAudio.duration;
        
        const progressFill = document.querySelector('.music-progress-fill');
        if (progressFill) progressFill.style.width = (percent * 100) + '%';
    }
    
    progressBar.addEventListener('mousedown', function(e) {
        e.stopPropagation();
        isDragging = true;
        updateProgress(e);
    });
    
    progressBar.addEventListener('touchstart', function(e) {
        e.stopPropagation();
        isDragging = true;
        updateProgress(e);
    }, { passive: false });
    
    document.addEventListener('mousemove', function(e) {
        if (isDragging) {
            e.stopPropagation();
            updateProgress(e);
        }
    });
    
    document.addEventListener('touchmove', function(e) {
        if (isDragging) {
            e.preventDefault();
            updateProgress(e);
        }
    }, { passive: false });
    
    document.addEventListener('mouseup', function() {
        isDragging = false;
    });
    
    document.addEventListener('touchend', function() {
        isDragging = false;
    });
}

document.addEventListener('click', function(e) {
    if (modernUiMusicBtn && modernUiMusicBtn.classList.contains('expanded') && !modernUiMusicBtn.contains(e.target)) {
        modernUiMusicBtn.classList.remove('expanded');
        modernUiMusicBtn.title = '';
    }
    if (settingsPanelBtn && settingsPanelBtn.classList.contains('expanded') && !settingsPanelBtn.contains(e.target)) {
        closeSettingsPanel();
    }
});
applyCustomBackground(customBackground);
});

document.addEventListener('DOMContentLoaded', function() {
    initUpdateCheck();
    checkUpdateInBackground();
});

const CURRENT_VERSION = '14.5';
const GITHUB_API = 'https://api.github.com/repos/itnproject/Minimalist-Homepage/releases/latest';
let latestRelease = null;
let updateChecked = false;

function compareVersion(v1, v2) {
    const n1 = v1.match(/\d+(?:\.\d+)*/)?.[0] || '';
    const n2 = v2.match(/\d+(?:\.\d+)*/)?.[0] || '';
    const arr1 = n1.split('.').map(Number);
    const arr2 = n2.split('.').map(Number);
    for (let i = 0; i < Math.max(arr1.length, arr2.length); i++) {
        const a = arr1[i] || 0, b = arr2[i] || 0;
        if (a > b) return 1;
        if (a < b) return -1;
    }
    return 0;
}

function renderMarkdownToHtml(md) {
    if (!md) return '';
    let escaped = md
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    let html = escaped
        .replace(/\r\n|\r|\n/g, '<br>')
        .replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')
        .replace(/__(.*?)__/g, '<b>$1</b>')
        .replace(/\*(.*?)\*/g, '<i>$1</i>')
        .replace(/_(.*?)_/g, '<i>$1</i>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2" target="_blank">$1</a>')
        .replace(/^\s*\- (.*?)(<br>|$)/gm, '<li>$1</li>')
        .replace(/<li>(.*?)<\/li>/g, '<ul><li>$1</li></ul>');
    html = html.replace(/<\/ul><ul>/g, '');
    return `<div class='update-markdown'>${html}</div>`;
}

async function fetchLatestRelease() {
    const updateInfoDiv = document.getElementById('updateInfo');
    const downloadUpdateBtn = document.getElementById('downloadUpdateBtn');
    if (!updateInfoDiv) return;
    updateChecked = true;
    updateInfoDiv.textContent = '正在检查更新...';
    try {
        const res = await fetch(GITHUB_API);
        if (!res.ok) throw new Error('网络错误');
        const data = await res.json();
        latestRelease = data;
        const latestVer = data.tag_name || data.name;
        const cmp = compareVersion(latestVer, CURRENT_VERSION);
        renderUpdateInfo(data, cmp);
        if (cmp > 0) notifyNewRelease(data);
    } catch (e) {
        updateChecked = false;
        updateInfoDiv.textContent = '检查更新失败: ' + e.message;
        if (downloadUpdateBtn) downloadUpdateBtn.style.display = 'none';
    }
}

function renderUpdateInfo(data, cmp) {
    const updateInfoDiv = document.getElementById('updateInfo');
    const downloadUpdateBtn = document.getElementById('downloadUpdateBtn');
    if (!updateInfoDiv) return;
    const latestVer = data.tag_name || data.name;
    updateInfoDiv.innerHTML = '';
    const verLine = document.createElement('b');
    verLine.textContent = '最新版本: ' + latestVer;
    updateInfoDiv.appendChild(verLine);

    if (cmp > 0) {
        updateInfoDiv.appendChild(document.createElement('br'));
        const newerLine = document.createElement('b');
        newerLine.style.color = '#d85831';
        newerLine.textContent = '有新版本可用！';
        updateInfoDiv.appendChild(newerLine);
        if (downloadUpdateBtn) downloadUpdateBtn.style.display = '';
    } else {
        updateInfoDiv.appendChild(document.createElement('br'));
        updateInfoDiv.appendChild(document.createTextNode('已是最新版本。'));
        if (downloadUpdateBtn) downloadUpdateBtn.style.display = 'none';
    }
    if (data.body) {
        updateInfoDiv.appendChild(document.createElement('br'));
        const bodyLabel = document.createElement('b');
        bodyLabel.textContent = '更新内容:';
        updateInfoDiv.appendChild(bodyLabel);
        const bodyWrap = document.createElement('div');
        bodyWrap.className = 'update-content-wrapper';
        bodyWrap.appendChild(parseHtmlToFragment(renderMarkdownToHtml(data.body)));
        updateInfoDiv.appendChild(bodyWrap);
    }
}

function notifyNewRelease(data) {
    const tag = data.tag_name;
    if (!tag || localStorage.getItem('lastNotifiedRelease') === tag) return;
    const title = data.name || ('极简首页 ' + tag);
    const url = data.html_url;
    localStorage.setItem('lastNotifiedRelease', tag);
    if (typeof showUpdateNotice === 'function') {
        showUpdateNotice('极简首页新版本', title + '，新版本已发布！', url);
    }
}

async function checkUpdateInBackground() {
    const lastCheck = localStorage.getItem('lastUpdateCheck');
    const now = Date.now();
    const oneWeek = 7 * 24 * 60 * 60 * 1000;
    if (lastCheck && now - parseInt(lastCheck) <= oneWeek) return;
    localStorage.setItem('lastUpdateCheck', now.toString());
    try {
        const res = await fetch(GITHUB_API);
        if (!res.ok) return;
        const data = await res.json();
        latestRelease = data;
        const latestVer = data.tag_name || data.name;
        if (compareVersion(latestVer, CURRENT_VERSION) > 0) notifyNewRelease(data);
    } catch (e) {
    }
}

function initUpdateCheck() {
    const checkUpdateBtn = document.getElementById('checkUpdateBtn');
    const downloadUpdateBtn = document.getElementById('downloadUpdateBtn');
    if (checkUpdateBtn) {
        checkUpdateBtn.onclick = fetchLatestRelease;
    }
    if (downloadUpdateBtn) {
        downloadUpdateBtn.onclick = async function() {
            if (!latestRelease) return;
            let asset = (latestRelease.assets || []).find(a => a.name.endsWith('.zip'));
            let url = asset ? asset.browser_download_url : latestRelease.zipball_url;
            if (!url) {
                showToast('未找到可用的下载链接');
                return;
            }
            showToast('正在下载更新包...');
            try {
                const a = document.createElement('a');
                a.href = url;
                a.download = '';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => {
                    alert('请解压并覆盖原文件夹后，重启浏览器。');
                }, 800);
            } catch (e) {
                showToast('下载失败: ' + e.message);
            }
        };
    }
    if (document.getElementById('updateInfo') && latestRelease) {
        renderUpdateInfo(latestRelease, compareVersion(latestRelease.tag_name || latestRelease.name, CURRENT_VERSION));
    }
}

function unloadAllExtensions() {
    console.log('unloadAllExtensions called, window._extCleanup:', !!window._extCleanup);
    loadedExtensions.forEach(ext => {
        if (ext.element && ext.element.parentNode) {
            ext.element.parentNode.removeChild(ext.element);
        }
        if (ext.cleanup && typeof ext.cleanup === 'function') {
            ext.cleanup();
        }
    });
    if (window._extCleanup && typeof window._extCleanup === 'function') {
        console.log('Calling window._extCleanup');
        window._extCleanup();
        window._extCleanup = null;
    }
    window._activeTranslation = null;
    document.querySelectorAll('[data-ext-id]').forEach(el => {
        if (el.parentNode) el.parentNode.removeChild(el);
    });
    loadedExtensions = [];
}

function loadExtensions() {
    unloadAllExtensions();
    if (enableExtensions !== '1') return;
    const currentModernUi = SyncStorage.getItem('modernUiEnabled', true);
    if (!currentModernUi) return;
    if (extensions.length === 0) return;

    extensions.forEach(ext => {
        if (!ext.enabled) return;
        loadExtension(ext);
    });
}

function loadExtension(ext) {
    if (!ext.id) {
        console.warn('扩展缺少 ID，跳过加载:', ext.name);
        return;
    }
    ExtDB.getExtension(ext.id).then(record => {
        if (!record || !record.files) {
            console.warn('扩展数据不存在于 IndexedDB:', ext.id);
            return;
        }
        Object.keys(record.files).forEach(fileName => {
            const content = record.files[fileName];
            const type = fileName.endsWith('.itnprojectjs') ? 'js' :
                         fileName.endsWith('.itnprojectcss') ? 'css' : 'project';
            if (type === 'js') {
                try {
                    const host = (typeof browser !== 'undefined' ? browser : chrome);
                    const shadowUrl = host.runtime.getURL('lib/sandbox/sandbox.html') + '?t=' + Date.now() + '&' + encodeURIComponent(ext.id);
                    window.dispatchEvent(new CustomEvent('itnproject-shadow', {
                        detail: { extId: ext.id, extName: ext.name, fileName: fileName, content: content, sandboxUrl: shadowUrl }
                    }));
                } catch (e) {
                    console.error('Error loading JS extension:', ext.name, fileName, e);
                    showToast('扩展执行错误: ' + ext.name + ' - ' + e.message);
                }
            } else if (type === 'css') {
                const style = document.createElement('style');
                style.textContent = content;
                style.setAttribute('data-ext-id', ext.id);
                document.head.appendChild(style);
                loadedExtensions.push({ ...ext, loaded: true, file: fileName, element: style });
            } else if (type === 'project') {
                const div = document.createElement('div');
                div.setAttribute('data-ext-id', ext.id);
                div.appendChild(parseHtmlToFragment(content));
                document.body.appendChild(div);
                loadedExtensions.push({ ...ext, loaded: true, file: fileName, element: div });
            }
        });
    }).catch(e => {
        console.error('加载扩展失败:', ext.name, e);
    });
}

function saveExtensions() {
    SyncStorage.setItem('extensions', extensions);
}

function renderExtensionList() {
    const listDiv = document.getElementById('extensionList');
    if (!listDiv) return;
    listDiv.innerHTML = '';
    if (extensions.length === 0) {
        listDiv.innerHTML = '<div class="extension-empty">暂无安装的扩展</div>';
        return;
    }
    extensions.forEach((ext, index) => {
        const div = document.createElement('div');
        div.className = 'extension-list-item';

        const info = document.createElement('div');
        info.className = 'extension-info';

        const dot = document.createElement('span');
        dot.className = 'extension-status-dot ' + (ext.enabled ? 'enabled' : 'disabled');

        const text = document.createElement('div');
        text.className = 'extension-text';
        const typeLabel = ext.type === 'theme' ? '主题' : '插件';
        const typeClass = ext.type === 'theme' ? 'ext-type-theme' : 'ext-type-plugin';

        const nameRow = document.createElement('div');
        nameRow.className = 'extension-name';
        nameRow.appendChild(document.createTextNode((ext.name == null ? '' : ext.name) + ' '));
        const typeBadge = document.createElement('span');
        typeBadge.className = 'ext-type-badge ' + typeClass;
        typeBadge.textContent = typeLabel;
        nameRow.appendChild(typeBadge);
        const verSpan = document.createElement('span');
        verSpan.className = 'ext-version';
        verSpan.textContent = 'v' + (ext.version || '1.0.0');
        nameRow.appendChild(verSpan);

        const pathRow = document.createElement('div');
        pathRow.className = 'extension-path';
        let pathText = ext.author || '未知';
        if (ext.description) pathText += ' · ' + ext.description;
        pathRow.textContent = pathText;

        text.appendChild(nameRow);
        text.appendChild(pathRow);

        info.appendChild(dot);
        info.appendChild(text);

        const controls = document.createElement('div');
        controls.className = 'extension-actions';

        const toggleBtn = document.createElement('button');
        toggleBtn.textContent = ext.enabled ? '禁用' : '启用';
        toggleBtn.className = 'extension-btn';
        toggleBtn.onclick = () => {
            ext.enabled = !ext.enabled;
            saveExtensions();
            renderExtensionList();
            loadExtensions();
        };

        const deleteBtn = document.createElement('button');
        deleteBtn.textContent = '删除';
        deleteBtn.className = 'extension-btn delete-btn';
        deleteBtn.onclick = () => {
            if (confirm('确定删除此扩展？')) {
                if (ext.id) { ExtDB.deleteExtension(ext.id).catch(() => {}); }
                extensions.splice(index, 1);
                saveExtensions();
                renderExtensionList();
                loadExtensions();
            }
        };

        controls.appendChild(toggleBtn);
        controls.appendChild(deleteBtn);
        div.appendChild(info);
        div.appendChild(controls);
        listDiv.appendChild(div);
    });
}

function getFolderNameFromFiles(files) {
    const paths = Array.from(files).map(file => (file.webkitRelativePath || file.name).replace(/\\/g, '/'));
    if (paths.length === 0) return `extension-${Date.now()}`;
    const hasSlash = paths.some(p => p.includes('/'));
    if (!hasSlash) {
        return `extension-${Date.now()}`;
    }
    const firstSegments = paths.map(p => p.split('/')[0]);
    const commonFirst = firstSegments[0];
    const allSame = firstSegments.every(seg => seg === commonFirst);
    return allSame ? commonFirst : `extension-${Date.now()}`;
}

function isValidExtensionFiles(files) {
    const fileNames = files.map(file => file.name.toLowerCase());
    return fileNames.some(name => name.endsWith('.itnproject')) &&
           fileNames.some(name => name.endsWith('.itnprojectcss')) &&
           fileNames.some(name => name.endsWith('.itnprojectjs'));
}

function processAutoInstall(files) {
    const fileList = Array.from(files);
    if (fileList.length === 0) {
        showToast('未选择任何文件');
        return;
    }

    const folderMap = {};
    const hasSlash = fileList.some(file => file.webkitRelativePath && file.webkitRelativePath.includes('/'));
    if (!hasSlash) {
        folderMap[getFolderNameFromFiles(fileList)] = fileList;
    } else {
        fileList.forEach(file => {
            const pathParts = (file.webkitRelativePath || file.name).replace(/\\/g, '/').split('/');
            const folderName = pathParts[0] || `extension-${Date.now()}`;
            if (!folderMap[folderName]) {
                folderMap[folderName] = [];
            }
            folderMap[folderName].push(file);
        });
    }

    const validFolders = Object.keys(folderMap).filter(folderName => isValidExtensionFiles(folderMap[folderName]));
    if (validFolders.length === 0) {
        showToast('未找到有效的扩展文件夹，扩展文件夹需包含 .itnproject、.itnprojectcss 和 .itnprojectjs');
        return;
    }

    validFolders.forEach(folderName => {
        const folderFiles = folderMap[folderName];
        const extFiles = {};
        let loadedCount = 0;
        const extensionFileCount = folderFiles.filter(file =>
            file.name.endsWith('.itnproject') ||
            file.name.endsWith('.itnprojectcss') ||
            file.name.endsWith('.itnprojectjs')
        ).length;

        folderFiles.forEach(file => {
            if (file.name.endsWith('.itnproject') ||
                file.name.endsWith('.itnprojectcss') ||
                file.name.endsWith('.itnprojectjs')) {
                const reader = new FileReader();
                reader.onload = (e) => {
                    extFiles[file.name] = e.target.result;
                    loadedCount++;
                    if (loadedCount === extensionFileCount) {
                        installExtension(folderName, extFiles);
                    }
                };
                reader.readAsText(file);
            }
        });
    });

    showToast(`发现并安装了 ${validFolders.length} 个扩展`);
}

function processManualInstall(files) {
    const fileList = Array.from(files);
    if (!isValidExtensionFiles(fileList)) {
        showToast('所选文件夹不包含完整扩展文件，请确保包含 .itnproject、.itnprojectcss 和 .itnprojectjs');
        return;
    }

    const folderName = getFolderNameFromFiles(fileList);
    const extFiles = {};
    let loadedCount = 0;
    const extensionFileCount = fileList.filter(file =>
        file.name.endsWith('.itnproject') ||
        file.name.endsWith('.itnprojectcss') ||
        file.name.endsWith('.itnprojectjs')
    ).length;

    fileList.forEach(file => {
        if (file.name.endsWith('.itnproject') ||
            file.name.endsWith('.itnprojectcss') ||
            file.name.endsWith('.itnprojectjs')) {
            const reader = new FileReader();
            reader.onload = (e) => {
                extFiles[file.name] = e.target.result;
                loadedCount++;
                if (loadedCount === extensionFileCount) {
                    installExtension(folderName, extFiles);
                }
            };
            reader.readAsText(file);
        }
    });
}

function installExtension(folderName, extFiles) {
    const projFile = Object.keys(extFiles).find(k => k.endsWith('.itnproject'));
    let meta = { name: folderName, version: '1.0.0', author: '未知', description: '', type: 'plugin' };
    if (projFile) {
        try {
            const parsed = JSON.parse(extFiles[projFile]);
            if (parsed.name) meta.name = parsed.name;
            if (parsed.version) meta.version = parsed.version;
            if (parsed.author) meta.author = parsed.author;
            if (parsed.description) meta.description = parsed.description;
            if (parsed.type) meta.type = parsed.type;
        } catch (e) {
            console.warn('解析 .itnproject 失败，使用默认元数据:', e);
        }
    }
    const id = 'ext-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    ExtDB.saveExtension(id, meta, extFiles).then(() => {
        const extEntry = { id, name: meta.name, version: meta.version, author: meta.author, description: meta.description, type: meta.type, enabled: true };
        extensions.push(extEntry);
        saveExtensions();
        renderExtensionList();
        loadExtension(extEntry);
        showToast('扩展 "' + meta.name + '" 安装成功');
    }).catch((e) => {
        console.error('保存扩展到 IndexedDB 失败:', e);
        showToast('扩展安装失败: ' + e.message);
    });
}

document.addEventListener('DOMContentLoaded', function() {
    window.addEventListener('message', function(e) {
        if (e.data && e.data.type === 'extTranslate' && e.data.translations) {
            window._activeTranslation = e.data.extName || 'Unknown';
            if (typeof _extApi.translate === 'function') {
                const cleanup = _extApi.translate(e.data.translations);
                const extRecord = loadedExtensions.find(ext => ext.name === e.data.extName);
                if (extRecord) {
                    extRecord.cleanup = cleanup;
                } else {
                    window._extCleanup = cleanup;
                }
            }
        }
    });

    const expandDirInput = document.getElementById('expandDirInput');
    if (expandDirInput) {
        expandDirInput.value = expandDir;
    }
    const saveExpandDirBtn = document.getElementById('saveExpandDirBtn');
    if (saveExpandDirBtn && expandDirInput) {
        saveExpandDirBtn.onclick = () => {
            const newDir = expandDirInput.value.trim();
            if (!newDir) {
                showToast('请输入扩展目录路径');
                return;
            }
            expandDir = newDir;
            SyncStorage.setItem('expandDir', expandDir);
            showToast('扩展目录已保存');
            loadExtensions();
            renderExtensionList();
        };
    }

    setTimeout(() => {
        loadExtensions();
        renderExtensionList();
    }, 10);

    const refreshBtn = document.getElementById('refreshExtensionsBtn');
    if (refreshBtn) {
        refreshBtn.onclick = () => {
            loadExtensions();
            renderExtensionList();
            showToast('扩展已刷新');
        };
    }

    const autoInstallBtn = document.getElementById('autoInstallBtn');
    const autoInstallInput = document.getElementById('autoInstallInput');
    if (autoInstallBtn && autoInstallInput) {
        autoInstallBtn.onclick = () => {
            const files = autoInstallInput.files;
            if (files.length === 0) {
                showToast('请选择扩展根目录');
                return;
            }
            processAutoInstall(files);
            autoInstallInput.value = '';
        };
    }

    const manualInstallBtn = document.getElementById('manualInstallBtn');
    const manualInstallInput = document.getElementById('manualInstallInput');

    if (manualInstallBtn && manualInstallInput) {
        manualInstallBtn.addEventListener('click', function() {
            manualInstallInput.click();
        });
        manualInstallInput.addEventListener('change', function() {
            const files = manualInstallInput.files;
            if (files.length === 0) {
                showToast('请选择扩展文件夹');
                return;
            }
            processManualInstall(files);
            manualInstallInput.value = '';
        });
    }
});

document.addEventListener('DOMContentLoaded', function() {
    const modernUiSwitch = document.getElementById('modernUiSwitch');
    const modernUiContainer = document.getElementById('modernUiContainer');
    const modernUiTime = document.getElementById('modernUiTime');
    const modernUiDate = document.getElementById('modernUiDate');
    const modernUiSearchInput = document.getElementById('modernUiSearchInput');
    const modernUiSearchBtn = document.getElementById('modernUiSearchBtn');
    const modernUiNav = document.getElementById('modernUiNav');
    const modernUiBg = document.getElementById('modernUiBg');
    const modernUiQuote = document.getElementById('modernUiQuote');
    const modernUiEngineSelector = document.getElementById('modernUiEngineSelector');
    const fallbackQuotes = window.fallbackQuotes || [];

    let isModernUi = SyncStorage.getItem('modernUiEnabled', true);

    function applyModernUiState() {
        if (isModernUi) {
            document.body.classList.add('modern-ui');
            if (modernUiSwitch) modernUiSwitch.checked = true;
            loadExtensions();
        } else {
            document.body.classList.remove('modern-ui');
            if (modernUiSwitch) modernUiSwitch.checked = false;
            unloadAllExtensions();
        }
    }

    function updateModernUiTime() {
        if (!modernUiTime || !modernUiDate) return;
        const now = new Date();
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        modernUiTime.textContent = `${hours}:${minutes}`;

        let showCurrentTime = SyncStorage.getItem('showCurrentTime', '1');
        if (showCurrentTime === null || showCurrentTime === undefined) showCurrentTime = '1';
        const isShow = (showCurrentTime === '1' || showCurrentTime === true || showCurrentTime === 1);
        modernUiTime.style.display = isShow ? '' : 'none';

        const options = { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' };
        const dateLocale = window._activeTranslation === 'English' ? 'en-US' : 'zh-CN';
        modernUiDate.textContent = now.toLocaleDateString(dateLocale, options);
    }

    function updateModernUiBg() {
        if (!modernUiBg) return;
        const bg = SyncStorage.getItem('customBackground', '');
        if (bg) {
            if (bg.startsWith('#') || bg.startsWith('rgb')) {
                modernUiBg.style.background = bg;
            } else if (bg.startsWith('http')) {
                modernUiBg.style.backgroundImage = `url(${bg})`;
            } else {
                modernUiBg.style.background = bg;
            }
        } else {
            const defaultBg = isDarkMode 
                ? 'linear-gradient(135deg, #1a202c 0%, #2d3748 100%)'
                : 'linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%)';
            modernUiBg.style.background = defaultBg;
        }
    }

    window.updateModernUiBg = updateModernUiBg;

    function showRandomQuote() {
        if (!modernUiQuote) return;
        let showQuote = SyncStorage.getItem('showQuote', '1');
        if (showQuote !== '1') return;
        const randomIndex = Math.floor(Math.random() * Math.max(fallbackQuotes.length, 1));
        modernUiQuote.textContent = fallbackQuotes.length ? `「 ${fallbackQuotes[randomIndex]} 」` : '';
    }

    function renderModernUiNav() {
        if (!modernUiNav) return;
        modernUiNav.innerHTML = '';

        const links = SyncStorage.getItem('customLinks', []);

        const iconMap = {
            'bilibili': 'fa-brands fa-bilibili',
            '哔哩哔哩': 'fa-brands fa-bilibili',
            'youtube': 'fa-brands fa-youtube',
            '谷歌': 'fa-brands fa-google',
            'google': 'fa-brands fa-google',
            'github': 'fa-brands fa-github',
            '微博': 'fa-brands fa-weibo',
            '微信': 'fa-brands fa-weixin',
            '知乎': 'fa-brands fa-zhihu',
            'twitter': 'fa-brands fa-twitter',
            'x': 'fa-brands fa-x-twitter',
            'facebook': 'fa-brands fa-facebook',
            'instagram': 'fa-brands fa-instagram',
            'tiktok': 'fa-brands fa-tiktok',
            '抖音': 'fa-brands fa-tiktok',
            '百度': 'fa-solid fa-paw',
            '必应': 'fa-solid fa-magnifying-glass',
            'bing': 'fa-solid fa-magnifying-glass',
            '邮箱': 'fa-solid fa-envelope',
            '邮件': 'fa-solid fa-envelope',
            '音乐': 'fa-solid fa-music',
            '视频': 'fa-solid fa-video',
            '图片': 'fa-solid fa-image',
            '文档': 'fa-solid fa-file',
            '云盘': 'fa-solid fa-cloud',
            '网盘': 'fa-solid fa-cloud',
        };

        links.forEach((link, index) => {
            const item = document.createElement('a');
            item.className = 'modern-ui-nav-item';
            item.href = safeUrl(link.url);
            item.target = '_blank';
            item.dataset.index = index;

            let iconClass = 'fa-solid fa-link';
            const lowerName = String(link.name == null ? '' : link.name).toLowerCase();
            for (const [key, icon] of Object.entries(iconMap)) {
                if (lowerName.includes(key)) {
                    iconClass = icon;
                    break;
                }
            }

            const iconEl = document.createElement('i');
            iconEl.className = iconClass;
            item.appendChild(iconEl);

            const tooltip = document.createElement('span');
            tooltip.className = 'nav-tooltip';
            tooltip.textContent = link.name == null ? '' : link.name;
            item.appendChild(tooltip);

            modernUiNav.appendChild(item);
        });

        const addBtn = document.createElement('div');
        addBtn.className = 'modern-ui-nav-add';
        addBtn.innerHTML = '<i class="fas fa-plus"></i>';
        addBtn.onclick = function() {
            openAddModal(addBtn);
        };
        modernUiNav.appendChild(addBtn);
    }

    function modernUiSearch() {
        const query = modernUiSearchInput.value.trim();
        if (!query) return;

        let searchUrl;
        const engine = SyncStorage.getItem('searchEngine', 'bing');

        switch (engine) {
            case 'baidu':
                searchUrl = `https://www.baidu.com/s?wd=${encodeURIComponent(query)}`;
                break;
            case 'google':
                searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
                break;
            case 'duckduckgo':
                searchUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
                break;
            case 'github':
                searchUrl = `https://github.com/search?q=${encodeURIComponent(query)}`;
                break;
            default:
                searchUrl = `https://cn.bing.com/search?q=${encodeURIComponent(query)}`;
        }

        window.location.href = searchUrl;
    }

    function updateModernUiEngineSelector() {
        if (!modernUiEngineSelector) return;
        const currentEngine = SyncStorage.getItem('searchEngine', 'bing');
        const buttons = modernUiEngineSelector.querySelectorAll('.modern-ui-engine-btn');
        buttons.forEach(btn => {
            btn.classList.remove('active');
            if (btn.dataset.engine === currentEngine) {
                btn.classList.add('active');
            }
        });
    }

    let quoteInterval = null;

    function initModernUi() {
        applyModernUiState();
        
        updateModernUiTime();
        updateModernUiBg();
        renderModernUiNav();
        updateModernUiEngineSelector();

        const showEngineSwitch = SyncStorage.getItem('showEngineSwitch', '1');
        if (modernUiEngineSelector) {
            modernUiEngineSelector.classList.toggle('hidden', showEngineSwitch !== '1');
        }

        const showDate = SyncStorage.getItem('showDate', '1');
        if (modernUiDate) {
            modernUiDate.style.display = showDate === '1' ? '' : 'none';
        }

        const autoHideNav = SyncStorage.getItem('autoHideNav', '0');
        if (modernUiNav) {
            modernUiNav.classList.toggle('auto-hide', autoHideNav === '1');
        }

        if (modernUiQuote) {
            if (showQuote === '1') {
                modernUiQuote.style.display = '';
                showRandomQuote();
                if (quoteInterval) clearInterval(quoteInterval);
                quoteInterval = setInterval(showRandomQuote, 60000);
            } else {
                modernUiQuote.style.display = 'none';
                if (quoteInterval) clearInterval(quoteInterval);
                quoteInterval = null;
            }
        }

        setInterval(updateModernUiTime, 1000);
    }
    window.initModernUi = initModernUi;
    let showQuote = SyncStorage.getItem('showQuote', '1');
    if (showQuote === null) showQuote = '1';
    if (!isModernUi) {
        applyModernUiState();
    } else {
        initModernUi();
    }

    // if (modernUiSwitch) {
    //     modernUiSwitch.addEventListener('change', function() {
    //         isModernUi = this.checked;
    //         SyncStorage.setItem('modernUiEnabled', isModernUi);
    //         applyModernUiState();
    //         if (isModernUi) {
    //             initModernUi();
    //         }
    //     });
    // }

    if (modernUiSearchInput) {
        modernUiSearchInput.addEventListener('keypress', function(e) {
            if (e.key === 'Enter') {
                modernUiSearch();
            }
        });
    }

    if (modernUiSearchBtn) {
        modernUiSearchBtn.addEventListener('click', modernUiSearch);
    }

    const toggleShowQuote = document.getElementById('toggleShowQuote');
    if (toggleShowQuote) {
        toggleShowQuote.checked = showQuote === '1';
        toggleShowQuote.addEventListener('change', function() {
            showQuote = this.checked ? '1' : '0';
            SyncStorage.setItem('showQuote', showQuote);
            if (modernUiQuote) {
                if (this.checked) {
                    modernUiQuote.style.display = '';
                    showRandomQuote();
                    if (quoteInterval) clearInterval(quoteInterval);
                    quoteInterval = setInterval(showRandomQuote, 60000);
                } else {
                    modernUiQuote.style.display = 'none';
                    if (quoteInterval) clearInterval(quoteInterval);
                    quoteInterval = null;
                }
            }
        });
    }

    const toggleShowEngineSwitch = document.getElementById('toggleShowEngineSwitch');
    if (toggleShowEngineSwitch) {
        let showEngineSwitch = SyncStorage.getItem('showEngineSwitch', '1');
        if (showEngineSwitch === null) showEngineSwitch = '1';
        toggleShowEngineSwitch.checked = showEngineSwitch === '1';
        const engineSelector = document.getElementById('modernUiEngineSelector');
        if (engineSelector) engineSelector.classList.toggle('hidden', showEngineSwitch !== '1');
        toggleShowEngineSwitch.addEventListener('change', function() {
            SyncStorage.setItem('showEngineSwitch', this.checked ? '1' : '0');
            if (engineSelector) engineSelector.classList.toggle('hidden', !this.checked);
        });
    }

    const toggleShowDate = document.getElementById('toggleShowDate');
    if (toggleShowDate) {
        let showDate = SyncStorage.getItem('showDate', '1');
        if (showDate === null) showDate = '1';
        toggleShowDate.checked = showDate === '1';
        const dateEl = document.getElementById('modernUiDate');
        if (dateEl) dateEl.style.display = showDate === '1' ? '' : 'none';
        toggleShowDate.addEventListener('change', function() {
            SyncStorage.setItem('showDate', this.checked ? '1' : '0');
            if (dateEl) dateEl.style.display = this.checked ? '' : 'none';
        });
    }

    let autoHideTimeout = null;
    const toggleAutoHideNav = document.getElementById('toggleAutoHideNav');
    if (toggleAutoHideNav) {
        let autoHideNav = SyncStorage.getItem('autoHideNav', '0');
        if (autoHideNav === null) autoHideNav = '0';
        toggleAutoHideNav.checked = autoHideNav === '1';
        const navEl = document.getElementById('modernUiNav');
        if (navEl) {
            navEl.classList.toggle('auto-hide', autoHideNav === '1');
            document.addEventListener('mousemove', function(e) {
                if (!toggleAutoHideNav.checked) return;
                const settingsPanel = document.getElementById('modernUiSettingsBtn');
                const linkModal = document.getElementById('linkModal');
                const contextMenu = document.getElementById('customContextMenu');
                if ((settingsPanel && settingsPanel.classList.contains('expanded')) ||
                    (linkModal && linkModal.style.display === 'block') ||
                    (contextMenu && contextMenu.classList.contains('show'))) return;
                const rect = navEl.getBoundingClientRect();
                const nearBottom = e.clientY >= window.innerHeight - 20 &&
                    e.clientX >= rect.left - 20 && e.clientX <= rect.right + 20;
                const overNav = e.clientY >= rect.top && e.clientY <= rect.bottom &&
                    e.clientX >= rect.left && e.clientX <= rect.right;
                const scheduleHide = function() {
                    autoHideTimeout = setTimeout(function() {
                        const sm = document.getElementById('modernUiSettingsBtn');
                        const lm = document.getElementById('linkModal');
                        const cm = document.getElementById('customContextMenu');
                        if ((sm && sm.classList.contains('expanded')) ||
                            (lm && lm.style.display === 'block') ||
                            (cm && cm.classList.contains('show'))) {
                            scheduleHide();
                            return;
                        }
                        navEl.classList.add('auto-hide');
                    }, 550);
                };
                if (nearBottom || overNav) {
                    clearTimeout(autoHideTimeout);
                    navEl.classList.remove('auto-hide');
                    scheduleHide();
                }
            });
        }
        toggleAutoHideNav.addEventListener('change', function() {
            SyncStorage.setItem('autoHideNav', this.checked ? '1' : '0');
            if (navEl) {
                navEl.classList.toggle('auto-hide', this.checked);
                if (!this.checked) {
                    clearTimeout(autoHideTimeout);
                    navEl.classList.remove('auto-hide');
                }
            }
        });
    }

    const toggleHideSettingsBtn = document.getElementById('toggleHideSettingsBtn');
    if (toggleHideSettingsBtn) {
        let hideSettingsBtn = SyncStorage.getItem('hideSettingsBtn', '0');
        if (hideSettingsBtn === null) hideSettingsBtn = '0';
        toggleHideSettingsBtn.checked = hideSettingsBtn === '1';
        document.body.classList.toggle('hide-settings-btn', hideSettingsBtn === '1');
        toggleHideSettingsBtn.addEventListener('change', function() {
            SyncStorage.setItem('hideSettingsBtn', this.checked ? '1' : '0');
            document.body.classList.toggle('hide-settings-btn', this.checked);
        });
    }

    const toggleSuperPerformance = document.getElementById('toggleSuperPerformance');
    if (toggleSuperPerformance) {
        let superPerformanceMode = SyncStorage.getItem('superPerformanceMode', '0');
        if (superPerformanceMode === null) superPerformanceMode = '0';
        toggleSuperPerformance.checked = superPerformanceMode === '1';
        document.body.classList.toggle('super-performance-mode', superPerformanceMode === '1');
        toggleSuperPerformance.addEventListener('change', function() {
            SyncStorage.setItem('superPerformanceMode', this.checked ? '1' : '0');
            document.body.classList.toggle('super-performance-mode', this.checked);
        });
    }

    const navSectionExpand = document.getElementById('navSectionExpand');
    const expandSection = document.querySelector('.settings-section[data-section="expand"]');
    function updateExtensionUiVisibility() {
        const enabled = enableExtensions === '1';
        if (navSectionExpand) {
            navSectionExpand.style.display = enabled ? '' : 'none';
        }
        if (expandSection) {
            expandSection.dataset.extensionDisabled = enabled ? '' : '1';
        }
    }

    const toggleEnableExtensions = document.getElementById('toggleEnableExtensions');
    if (toggleEnableExtensions) {
        toggleEnableExtensions.checked = enableExtensions === '1';
        toggleEnableExtensions.addEventListener('change', function() {
            enableExtensions = this.checked ? '1' : '0';
            SyncStorage.setItem('enableExtensions', enableExtensions);
            loadExtensions();
            updateExtensionUiVisibility();
            if (!this.checked) {
                const sidebar = document.querySelector('.settings-sidebar');
                if (sidebar) {
                    const activeLi = sidebar.querySelector('li.active');
                    if (activeLi && activeLi.getAttribute('data-section') === 'expand') {
                        const generalLi = sidebar.querySelector('li[data-section="general"]');
                        if (generalLi) generalLi.click();
                    }
                }
            }
        });
    }
    updateExtensionUiVisibility();

    const toggleClickQuoteChange = document.getElementById('toggleClickQuoteChange');
    if (toggleClickQuoteChange) {
        let clickQuoteChange = SyncStorage.getItem('clickQuoteChange', '0');
        toggleClickQuoteChange.checked = clickQuoteChange === '1';
        toggleClickQuoteChange.addEventListener('change', function() {
            SyncStorage.setItem('clickQuoteChange', this.checked ? '1' : '0');
        });
    }

    if (modernUiQuote) {
        modernUiQuote.addEventListener('click', function() {
            if (SyncStorage.getItem('clickQuoteChange', '0') === '1') {
                showRandomQuote();
            }
        });
        modernUiQuote.style.cursor = 'default';
    }

    if (modernUiEngineSelector) {
        modernUiEngineSelector.addEventListener('click', function(e) {
            if (e.target.classList.contains('modern-ui-engine-btn')) {
                const engine = e.target.dataset.engine;
                SyncStorage.setItem('searchEngine', engine);
                currentEngine = engine;
                updateModernUiEngineSelector();
                showToast(`已切换到${engineNames[engine] || engine}搜索`);
            }
        });
    }

    if (isModernUi) {
        initModernUi();
    }

    const applyBgBtn = document.getElementById('applyBgBtn');
    if (applyBgBtn) {
        const originalOnclick = applyBgBtn.onclick;
        applyBgBtn.onclick = function() {
            if (originalOnclick) originalOnclick();
            if (isModernUi) {
                setTimeout(updateModernUiBg, 100);
            }
        };
    }

    const originalSaveLinks = saveLinks;
    saveLinks = function() {
        originalSaveLinks();
        if (isModernUi) {
            setTimeout(renderModernUiNav, 100);
        }
    };

    const customContextMenu = document.getElementById('customContextMenu');
    if (customContextMenu) {
        let currentNavIndex = -1;
        let contextMenuTarget = null;

        document.addEventListener('contextmenu', function(e) {
            e.preventDefault();
            contextMenuTarget = document.activeElement;
            
            let x = e.clientX;
            let y = e.clientY;
            
            const navItem = e.target.closest('.modern-ui-nav-item');
            if (navItem && navItem.dataset.index !== undefined) {
                currentNavIndex = parseInt(navItem.dataset.index);
                customContextMenu.innerHTML = `
                    <div class="context-menu-item" data-action="edit">
                        <i class="fas fa-edit"></i>
                        <span>编辑</span>
                    </div>
                    <div class="context-menu-divider"></div>
                    <div class="context-menu-item context-menu-item-danger" data-action="delete">
                        <i class="fas fa-trash-alt"></i>
                        <span>删除</span>
                    </div>
                `;
            } else {
                currentNavIndex = -1;
                customContextMenu.innerHTML = `
                    <div class="context-menu-item" data-action="refresh">
                        <i class="fas fa-sync-alt"></i>
                        <span>刷新</span>
                    </div>
                    <div class="context-menu-divider"></div>
                    <div class="context-menu-item" data-action="cut">
                        <i class="fas fa-cut"></i>
                        <span>剪切</span>
                    </div>
                    <div class="context-menu-item" data-action="copy">
                        <i class="fas fa-copy"></i>
                        <span>复制</span>
                    </div>
                    <div class="context-menu-item" data-action="paste">
                        <i class="fas fa-paste"></i>
                        <span>粘贴</span>
                    </div>
                `;
            }
            
            customContextMenu.classList.add('show');
            
            const menuRect = customContextMenu.getBoundingClientRect();
            if (y + menuRect.height > window.innerHeight) {
                y = y - menuRect.height;
            }
            if (x + menuRect.width > window.innerWidth) {
                x = x - menuRect.width;
            }
            
            customContextMenu.style.left = x + 'px';
            customContextMenu.style.top = y + 'px';
        });

        customContextMenu.addEventListener('click', function(e) {
            const item = e.target.closest('.context-menu-item');
            if (!item) return;
            e.stopPropagation();
            const action = item.dataset.action;
            
            switch(action) {
                case 'refresh':
                    location.reload();
                    break;
                case 'cut':
                    document.execCommand('cut');
                    break;
                case 'copy':
                    document.execCommand('copy');
                    break;
                case 'paste':
                    navigator.clipboard.readText().then(text => {
                        const target = contextMenuTarget;
                        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
                            target.focus();
                            const start = target.selectionStart || 0;
                            const end = target.selectionEnd || 0;
                            target.value = target.value.substring(0, start) + text + target.value.substring(end);
                            target.selectionStart = target.selectionEnd = start + text.length;
                            target.dispatchEvent(new Event('input', { bubbles: true }));
                        } else {
                            const searchInput = document.getElementById('searchInput');
                            if (searchInput) {
                                searchInput.value = text;
                                searchInput.focus();
                                searchInput.dispatchEvent(new Event('input', { bubbles: true }));
                            }
                        }
                    }).catch(err => {
                        showToast('粘贴失败: ' + err.message);
                    });
                    break;
                case 'edit':
                    if (currentNavIndex >= 0) {
                        const navItemEl = document.querySelector(`.modern-ui-nav-item[data-index="${currentNavIndex}"]`) ||
                            document.querySelector(`.nav-item[data-index="${currentNavIndex}"]`);
                        openEditModal(currentNavIndex, navItemEl);
                    }
                    break;
                case 'delete':
                    if (currentNavIndex >= 0) {
                        removeLink(currentNavIndex);
                    }
                    break;
            }
            
            customContextMenu.classList.remove('show');
        });

        document.addEventListener('click', function() {
            customContextMenu.classList.remove('show');
        });

        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') {
                customContextMenu.classList.remove('show');
            }
        });
    }
});