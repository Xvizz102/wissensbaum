/** Ссылки из уроков и чата открываем в браузере: переход внутри окна увёл бы из приложения. */
export function guardLinks() {
  if (!("__TAURI_INTERNALS__" in window)) return;
  const stop = (e: MouseEvent) => {
    const a = (e.target as Element).closest?.("a[href]");
    const href = a?.getAttribute("href");
    if (!href || href.startsWith("#") || a!.hasAttribute("download")) return;
    e.preventDefault();
    if (href.startsWith("https://")) import("@tauri-apps/api/core").then(({ invoke }) => invoke("open_url", { url: href }));
  };
  document.addEventListener("click", stop, true);
  document.addEventListener("auxclick", stop, true);
}
