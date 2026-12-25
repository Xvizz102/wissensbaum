// Модель данных «хранилища» (vault). Всё лежит в одном JSON-файле,
// чтобы его могли читать и писать и приложение, и MCP-сервер, и человек руками.

export type NodeKind = "chapter" | "topic";

/** Состояние узла в дереве прокачки. Вычисляется, кроме mastered-полей. */
export type NodeStatus =
  | "locked" // не пройдены пререквизиты
  | "available" // можно начинать
  | "weak" // провален тест: просевшая тема
  | "mastered" // закрыта комплексным тестом
  | "rusty"; // закрыта, но пора повторить

export interface Subject {
  id: string;
  title: string;
  color: string;
}

export interface KNode {
  id: string;
  subjectId: string;
  /** Глава, к которой относится тема (или родительская тема при ветвлении). */
  parentId?: string;
  kind: NodeKind;
  title: string;
  summary: string;
  /** Конспект в Markdown, пишет ИИ или человек. */
  content: string;
  keywords: string[];
  /** Откуда взято: имя файла, страница. */
  sources: string[];
  /** Урок: что научишься, сколько минут, примеры с объяснениями, задачи для себя. */
  goals?: string[];
  minutes?: number;
  examples?: Example[];
  tasks?: Task[];
  /** Вспомогательная тема (приёмы для сложных задач): необязательна, ничего не запирает. */
  support?: boolean;
  /** К какой основной теме относится. */
  supportFor?: string;
  /** Прогресс */
  masteredAt?: string;
  reviewIntervalDays?: number;
  weak?: boolean;
}

export interface Example {
  title?: string;
  problem: string;
  solution: string;
  explanation?: string;
}

export interface TaskPart {
  id: string;
  kind: "number" | "choice" | "open";
  prompt: string;
  options?: string[];
  answer: string | number;
  tolerance?: number;
  hint?: string;
  solution?: string;
}

export interface Task {
  id: string;
  /** Многошаговая задача: prompt — общее условие, части решаются по очереди. */
  parts?: TaskPart[];
  /** Для задачи без parts. */
  kind?: "number" | "choice" | "open";
  prompt: string;
  options?: string[];
  /** number — число, choice — индекс варианта, open — эталон текстом. */
  answer?: string | number;
  tolerance?: number;
  hint?: string;
  solution?: string;
}

/**
 * prereq — пререквизит: в тексте ссылка на ранее пройденное («wie bereits bekannt»,
 *          «vgl. Kapitel 3»). Запирает узел `to`, пока `from` не закрыт.
 * link   — межпредметная/боковая связь («mithilfe von», «verwendet»). Ничего не запирает.
 */
export type EdgeType = "prereq" | "link";

export interface KEdge {
  id: string;
  from: string;
  to: string;
  type: EdgeType;
  /** Предложение из материала, на основании которого создана связь. */
  evidence?: string;
  keyword?: string;
}

/** Векторы проверки: тест обязан бить по теме с разных сторон. */
export type TestVector = "recall" | "apply" | "find_error" | "explain" | "transfer";

export interface Question {
  id: string;
  vector: TestVector;
  prompt: string;
  kind: "open" | "choice" | "number";
  options?: string[];
  /** Для choice — индекс верного варианта; для number — число; для open — эталонный ответ. */
  answer: string | number;
  tolerance?: number;
  /** Общий кейс (md): ситуация/данные, над вопросом. Одинаковый context = цепочка вопросов. */
  context?: string;
  rubric?: string;
  /** Какие узлы проверяет вопрос. При ошибке подсвечиваются именно они. */
  targetNodeIds: string[];
}

export interface Test {
  id: string;
  nodeId: string;
  /** subject — проверочный тест всего предмета (вкладка «Проверка»), nodeId = id предмета. */
  scope: "topic" | "chapter" | "subject" | "exam";
  /** Для частей КР: сколько минут отведено. */
  minutes?: number;
  passThreshold: number; // 0..1
  questions: Question[];
}

export interface Attempt {
  id: string;
  testId: string;
  at: string;
  score: number;
  passed: boolean;
  results: { questionId: string; correct: boolean; feedback?: string }[];
  weakNodeIds: string[];
}

export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
  at: string;
}

export interface Vault {
  version: 1;
  subjects: Subject[];
  nodes: KNode[];
  edges: KEdge[];
  tests: Test[];
  attempts: Attempt[];
  chat: ChatMessage[];
  /** Ответы проверочных тестов по предметам: можно бросить и продолжить. */
  placement?: Record<string, PlacementState>;
  /** Решённые задачи урока: nodeId → taskId → решил верно. */
  practice?: Record<string, Record<string, boolean>>;
  /** Незаконченные тесты: testId → ответы и где остановился. */
  drafts?: Record<string, TestDraft>;
}

export interface TestDraft {
  answers: Record<string, string>;
  idx: number;
  /** Сколько секунд уже ушло (для частей КР с лимитом времени). */
  elapsed?: number;
  updatedAt: string;
}

export interface PlacementState {
  /** questionId → ответил верно */
  answers: Record<string, boolean>;
  /** Темы, закрытые этой проверкой. */
  closed: string[];
  updatedAt: string;
}

export type ProviderKind = "anthropic" | "openai" | "none";

export interface Settings {
  lang: "ru" | "de" | "en";
  /** Версия выбора языка (2 = немецкий по умолчанию с v0.8). */
  langV?: number;
  provider: ProviderKind;
  anthropic: { apiKey: string; model: string };
  openai: { apiKey: string; model: string; baseUrl: string };
  /** Через сколько дней закрытая тема впервые «ржавеет». */
  firstReviewDays: number;
}

/** Операции, которыми ИИ (через чат или MCP) меняет карту. */
export type Op =
  | { op: "add_subject"; id: string; title: string; color?: string }
  | {
      op: "upsert_node";
      id: string;
      subjectId: string;
      parentId?: string;
      kind: NodeKind;
      title: string;
      summary?: string;
      content?: string;
      keywords?: string[];
      sources?: string[];
      goals?: string[];
      minutes?: number;
      examples?: Example[];
      tasks?: Task[];
      support?: boolean;
      supportFor?: string;
    }
  | { op: "add_edge"; from: string; to: string; type: EdgeType; evidence?: string; keyword?: string }
  | { op: "remove_edge"; from: string; to: string }
  | { op: "upsert_test"; test: Test };
