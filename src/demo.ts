import type { Vault } from "./types";

/** Пример карты, чтобы оболочка не была пустой при первом запуске. Удаляется кнопкой «Очистить». */
export function demoVault(): Vault {
  return {
    version: 1,
    subjects: [
      { id: "mathe", title: "Mathematik", color: "#7c9cff" },
      { id: "bwl", title: "BWL", color: "#ffb86b" },
      { id: "inf", title: "Informatik", color: "#6be4a3" },
    ],
    nodes: [
      { id: "mathe.k1", subjectId: "mathe", kind: "chapter", title: "Kapitel 1 · Funktionen", summary: "Что нужно знать: числа, переменные, координатная плоскость.", content: "", keywords: ["Funktion"], sources: [] },
      { id: "mathe.basis", subjectId: "mathe", parentId: "mathe.k1", kind: "topic", title: "Variablen & Koordinaten", summary: "База: переменная, пара (x, y), оси.", content: "", keywords: ["Variable", "Koordinatensystem"], sources: [] },
      { id: "mathe.funktion", subjectId: "mathe", parentId: "mathe.k1", kind: "topic", title: "Was ist eine Funktion?", summary: "Каждому x ровно одно y.", content: "Eine **Funktion** ordnet jedem Element der Definitionsmenge genau ein Element der Wertemenge zu.", keywords: ["Funktion", "Definitionsmenge", "Wertemenge"], sources: [] },
      { id: "mathe.linear", subjectId: "mathe", parentId: "mathe.funktion", kind: "topic", title: "Lineare Funktionen", summary: "f(x) = mx + b", content: "", keywords: ["linear", "Steigung", "Achsenabschnitt"], sources: [] },
      { id: "mathe.nonlinear", subjectId: "mathe", parentId: "mathe.funktion", kind: "topic", title: "Nichtlineare Funktionen", summary: "Quadratische, Exponential-…", content: "", keywords: ["quadratisch", "exponentiell"], sources: [] },
      { id: "mathe.quad", subjectId: "mathe", parentId: "mathe.nonlinear", kind: "topic", title: "Quadratische Funktionen", summary: "Parabeln, Scheitelpunkt.", content: "", keywords: ["Parabel"], sources: [] },
      { id: "mathe.exp", subjectId: "mathe", parentId: "mathe.nonlinear", kind: "topic", title: "Exponentialfunktionen", summary: "Wachstum und Zerfall.", content: "", keywords: ["exponentiell"], sources: [] },
      { id: "mathe.steigung", subjectId: "mathe", parentId: "mathe.linear", kind: "topic", title: "Steigung & Achsenabschnitt", summary: "m und b ablesen.", content: "", keywords: ["Steigung"], sources: [] },
      { id: "mathe.k2", subjectId: "mathe", kind: "chapter", title: "Kapitel 2 · Differentialrechnung", summary: "Нужно: функции, наклон прямой.", content: "", keywords: ["Ableitung"], sources: [] },
      { id: "mathe.ableitung", subjectId: "mathe", parentId: "mathe.k2", kind: "topic", title: "Ableitung", summary: "Momentane Änderungsrate.", content: "", keywords: ["Ableitung"], sources: [] },
      { id: "mathe.regeln", subjectId: "mathe", parentId: "mathe.ableitung", kind: "topic", title: "Ableitungsregeln", summary: "Produkt-, Kettenregel.", content: "", keywords: ["Kettenregel"], sources: [] },
      { id: "mathe.extrem", subjectId: "mathe", parentId: "mathe.ableitung", kind: "topic", title: "Extremwerte", summary: "Hoch- und Tiefpunkte.", content: "", keywords: ["Extremum"], sources: [] },
      { id: "inf.k1", subjectId: "inf", kind: "chapter", title: "Kapitel 1 · Algorithmen", summary: "", content: "", keywords: [], sources: [] },
      { id: "inf.var", subjectId: "inf", parentId: "inf.k1", kind: "topic", title: "Variablen & Datentypen", summary: "", content: "", keywords: ["Datentyp"], sources: [] },
      { id: "inf.loops", subjectId: "inf", parentId: "inf.var", kind: "topic", title: "Schleifen", summary: "", content: "", keywords: ["Schleife"], sources: [] },
      { id: "inf.komplex", subjectId: "inf", parentId: "inf.loops", kind: "topic", title: "Laufzeitkomplexität", summary: "O(n), O(n²)…", content: "", keywords: ["Komplexität"], sources: [] },
      { id: "bwl.k1", subjectId: "bwl", kind: "chapter", title: "Kapitel 1 · Kosten", summary: "", content: "", keywords: [], sources: [] },
      { id: "bwl.kosten", subjectId: "bwl", parentId: "bwl.k1", kind: "topic", title: "Kostenfunktion", summary: "K(x) = Kf + kv·x", content: "", keywords: ["Kostenfunktion", "Fixkosten", "variable Kosten"], sources: [] },
      { id: "bwl.breakeven", subjectId: "bwl", parentId: "bwl.kosten", kind: "topic", title: "Break-even-Analyse", summary: "Erlös = Kosten.", content: "", keywords: ["Break-even"], sources: [] },
      { id: "bwl.gewinn", subjectId: "bwl", parentId: "bwl.kosten", kind: "topic", title: "Gewinnmaximierung", summary: "", content: "", keywords: ["Gewinn"], sources: [] },
    ],
    edges: [
      { id: "e1", from: "mathe.basis", to: "mathe.funktion", type: "prereq", evidence: "Wie bereits aus dem Abschnitt Koordinaten bekannt …", keyword: "wie bereits" },
      { id: "e3", from: "mathe.linear", to: "mathe.ableitung", type: "prereq", evidence: "Wie bereits bei der Steigung einer Geraden gesehen …", keyword: "wie bereits" },
      { id: "e4", from: "mathe.extrem", to: "bwl.gewinn", type: "link", evidence: "Das Gewinnmaximum wird mithilfe der ersten Ableitung bestimmt.", keyword: "mithilfe" },
      { id: "e5", from: "mathe.quad", to: "inf.komplex", type: "link", evidence: "Quadratische Laufzeit wird mit einer quadratischen Funktion beschrieben.", keyword: "beschrieben" },
      { id: "e2", from: "mathe.linear", to: "bwl.kosten", type: "link", evidence: "Die Kostenfunktion wird mithilfe einer linearen Funktion dargestellt.", keyword: "mithilfe" },
    ],
    tests: [
      {
        id: "t.basis",
        nodeId: "mathe.basis",
        scope: "topic",
        passThreshold: 0.8,
        questions: [
          { id: "q1", vector: "recall", kind: "choice", prompt: "Welche Achse ist im Koordinatensystem die y-Achse?", options: ["Die waagerechte", "Die senkrechte"], answer: 1, targetNodeIds: ["mathe.basis"] },
          { id: "q2", vector: "apply", kind: "open", prompt: "Gib den Punkt an, der 3 nach rechts und 2 nach unten vom Ursprung liegt.", answer: "(3, -2)", targetNodeIds: ["mathe.basis"] },
          { id: "q3", vector: "find_error", kind: "open", prompt: "Ein Student schreibt den Punkt (x=2, y=5) als (5, 2). Was ist falsch?", answer: "Reihenfolge vertauscht: zuerst x, dann y → (2, 5).", targetNodeIds: ["mathe.basis"] },
        ],
      },
    ],
    attempts: [],
    chat: [
      { role: "assistant", content: "Привет! Скинь сюда конспект, текст главы или вставь кусок PDF — я разложу его на главы и темы, найду пререквизиты и межпредметные связи и соберу тесты.", at: new Date().toISOString() },
    ],
  };
}
