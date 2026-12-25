// Клавиатура и скринридер. Общее для всех экранов, чтобы не повторять в каждом:
//  - ссылки и строки списка без href доступны с Tab, Enter и пробел работают как клик;
//  - под открытым уроком или окном фон недоступен с Tab, после закрытия фокус возвращается;
//  - длинный урок сразу листается пробелом, стрелками и PageDown.

const LINKS = "a[data-go], a[data-w], .li[data-go], span.chip[data-go]";
const LAYERS = ".lesson:not(.closing), .modal:not(.closing), .palette:not(.closing)";

/** Фокус нигде: на странице или в окне, которое уже исчезает. */
const isIdle = () => {
  const a = document.activeElement;
  return !a || a === document.body || !!a.closest(".closing");
};

export function startA11y() {
  let back: HTMLElement | null = null;
  let lastFocus: HTMLElement | null = null;
  document.addEventListener("focusin", (e) => {
    if ((e.target as HTMLElement).closest("#app")) lastFocus = e.target as HTMLElement;
  });

  const sync = () => {
    document.querySelectorAll<HTMLElement>(LINKS).forEach((e) => {
      if (e.hasAttribute("tabindex")) return; // у <a> без href свойство tabIndex и так 0, смотрим на атрибут
      e.tabIndex = 0;
      e.setAttribute("role", e.matches("a") ? "link" : "button");
    });
    document.querySelectorAll<HTMLElement>(".lesson, .modal, .palette").forEach((e) => {
      if (e.hasAttribute("role")) return;
      e.setAttribute("role", "dialog");
      e.setAttribute("aria-modal", "true");
    });

    const app = document.getElementById("app")!;
    const open = !!document.querySelector(LAYERS);
    if (open && !app.inert) {
      back = lastFocus;
      app.inert = true;
    } else if (!open && app.inert) {
      app.inert = false;
      // Не сразу: иначе Enter, которым закрыли окно, нажмёт и кнопку, получившую фокус.
      const to = back;
      back = null;
      setTimeout(() => {
        if (!app.inert && to?.isConnected && isIdle()) to.focus({ preventScroll: true });
      }, 40);
    }
    // Урок перерисовался, и фокус пропал: отдаём его прокручиваемой части.
    const main = document.querySelector<HTMLElement>(".lesson:not(.closing) .ls-main");
    if (main && isIdle() && !document.querySelector(".modal, .palette")) {
      main.tabIndex = -1;
      main.focus({ preventScroll: true });
    }
  };
  new MutationObserver(sync).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });

  document.addEventListener("keydown", (e) => {
    const el = e.target as HTMLElement;
    if ((e.key === "Enter" || e.key === " ") && el.matches?.(LINKS)) {
      e.preventDefault();
      el.click();
    }
  });
}
