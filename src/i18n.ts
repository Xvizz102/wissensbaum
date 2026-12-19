type Dict = Record<string, string>;

const ru: Dict = {
  map: "Карта", list: "Общий список", chat: "Главный чат", node: "Узел", settings: "Настройки",
  all_subjects: "Все предметы", send: "Отправить", attach: "Файл", thinking: "Строю карту…",
  chat_ph: "Вставь конспект, главу или задай вопрос. Ctrl+Enter — отправить",
  locked: "заперто", available: "доступно", weak: "просело", mastered: "закрыто", rusty: "заржавело",
  needs: "Нужно до", unlocks: "Открывает", links: "Связи с другими темами", sources: "Источники", keywords: "Ключевые слова",
  take_test: "Пройти комплексный тест", review: "Повторить (тест)", chapter_test: "Итоговый тест главы",
  chapter_not_ready: "Итоговый тест откроется, когда закроешь все темы главы",
  gen_test: "Сгенерировать тест через ИИ", no_test: "Теста пока нет", locked_hint: "Сначала закрой пререквизиты",
  submit: "Сдать", close: "Закрыть", passed: "Пройдено", failed: "Не пройдено", weak_nodes: "Подтянуть",
  self_check: "ИИ не подключён — сверь с эталоном и отметь сам", correct: "верно", reference: "Эталон",
  provider: "Провайдер ИИ", none: "Не подключён (только MCP)", api_key: "API-ключ", model: "Модель", base_url: "Base URL",
  first_review: "Первое повторение через, дней", lang: "Язык", vault: "Файл карты", save: "Сохранить",
  clear: "Очистить карту", demo: "Загрузить пример", export: "Экспорт JSON", mcp_title: "Подключить агента (MCP)",
  search: "Поиск по темам…", empty_node: "Выбери узел на карте", grading: "Проверяю…",
  v_recall: "вспомнить", v_apply: "применить", v_find_error: "найти ошибку", v_explain: "объяснить", v_transfer: "перенести",
  prereq: "пререквизит", link: "связь", reload_ext: "Карта обновлена извне (MCP)", fit: "Вписать", tree_view: "Дерево", star_view: "Звёздная карта", map_empty: "Карта пока пустая. Скинь конспект или главу в главный чат, и ИИ построит созвездия.", chat_empty: "Вставь сюда текст главы, конспект или файл (.txt, .md). ИИ разложит его на главы и темы, найдёт связи и соберёт тесты. Сначала подключи ИИ в ⚙ Настройках.", nav_hint: "Колесо — зум · перетаскивание — сдвиг · стрелки/WASD · +/− · 0 — вписать",
};

const de: Dict = {
  ...ru,
  map: "Karte", list: "Gesamtliste", chat: "Haupt-Chat", node: "Knoten", settings: "Einstellungen",
  all_subjects: "Alle Fächer", send: "Senden", attach: "Datei", thinking: "Baue Karte…",
  chat_ph: "Skript, Kapitel einfügen oder Frage stellen. Strg+Enter senden",
  locked: "gesperrt", available: "verfügbar", weak: "schwach", mastered: "gemeistert", rusty: "eingerostet",
  needs: "Voraussetzungen", unlocks: "Schaltet frei", links: "Querverbindungen", sources: "Quellen", keywords: "Schlüsselwörter",
  take_test: "Komplextest starten", review: "Wiederholen (Test)", chapter_test: "Kapitel-Abschlusstest",
  chapter_not_ready: "Abschlusstest öffnet sich, wenn alle Themen gemeistert sind",
  gen_test: "Test per KI erzeugen", no_test: "Noch kein Test", locked_hint: "Erst Voraussetzungen meistern",
  submit: "Abgeben", close: "Schließen", passed: "Bestanden", failed: "Nicht bestanden", weak_nodes: "Nacharbeiten",
  self_check: "Keine KI verbunden — mit Musterlösung vergleichen", correct: "richtig", reference: "Musterlösung",
  provider: "KI-Anbieter", none: "Keiner (nur MCP)", first_review: "Erste Wiederholung nach Tagen", lang: "Sprache",
  vault: "Kartendatei", save: "Speichern", clear: "Karte leeren", demo: "Beispiel laden", export: "JSON exportieren",
  mcp_title: "Agent verbinden (MCP)", search: "Themen suchen…", empty_node: "Knoten auf der Karte wählen", grading: "Prüfe…",
  v_recall: "erinnern", v_apply: "anwenden", v_find_error: "Fehler finden", v_explain: "erklären", v_transfer: "übertragen",
  prereq: "Voraussetzung", link: "Verbindung", reload_ext: "Karte extern aktualisiert (MCP)", fit: "Einpassen", tree_view: "Baum", star_view: "Sternkarte", map_empty: "Die Karte ist noch leer. Füge ein Skript oder Kapitel in den Haupt-Chat ein.", chat_empty: "Kapiteltext, Skript oder Datei (.txt, .md) hier einfügen. Zuerst KI in ⚙ verbinden.", nav_hint: "Mausrad — Zoom · Ziehen — verschieben · Pfeile/WASD · +/− · 0 — einpassen",
};

const en: Dict = {
  ...ru,
  map: "Map", list: "All topics", chat: "Main chat", node: "Node", settings: "Settings",
  all_subjects: "All subjects", send: "Send", attach: "File", thinking: "Building map…",
  chat_ph: "Paste notes, a chapter or ask. Ctrl+Enter to send",
  locked: "locked", available: "available", weak: "weak", mastered: "mastered", rusty: "rusty",
  needs: "Requires", unlocks: "Unlocks", links: "Cross-links", sources: "Sources", keywords: "Keywords",
  take_test: "Take complex test", review: "Review (test)", chapter_test: "Chapter final test",
  chapter_not_ready: "Final test unlocks once every topic is mastered",
  gen_test: "Generate test with AI", no_test: "No test yet", locked_hint: "Master prerequisites first",
  submit: "Submit", close: "Close", passed: "Passed", failed: "Failed", weak_nodes: "Work on",
  self_check: "No AI connected — compare with the reference", correct: "correct", reference: "Reference",
  provider: "AI provider", none: "None (MCP only)", first_review: "First review after days", lang: "Language",
  vault: "Map file", save: "Save", clear: "Clear map", demo: "Load example", export: "Export JSON",
  mcp_title: "Connect an agent (MCP)", search: "Search topics…", empty_node: "Pick a node on the map", grading: "Grading…",
  v_recall: "recall", v_apply: "apply", v_find_error: "find the error", v_explain: "explain", v_transfer: "transfer",
  prereq: "prerequisite", link: "link", reload_ext: "Map updated externally (MCP)", fit: "Fit", tree_view: "Tree", star_view: "Star map", map_empty: "The map is empty. Paste notes or a chapter into the main chat.", chat_empty: "Paste a chapter, notes or a file (.txt, .md). Connect an AI in ⚙ first.", nav_hint: "Wheel — zoom · drag — pan · arrows/WASD · +/− · 0 — fit",
};

const dicts = { ru, de, en };
let cur: Dict = ru;

export function setLang(l: keyof typeof dicts) {
  cur = dicts[l] ?? ru;
}
export const t = (k: string) => cur[k] ?? k;
