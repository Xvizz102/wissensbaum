import type { Core } from "cytoscape";

// «Камера» карты: всё движение идёт через один цикл анимации.
//  - колесо/тачпад: крупный шаг зума, но камера плавно догоняет цель (к курсору);
//  - перетаскивание: после отпускания карта катится по инерции и мягко тормозит;
//  - клавиши: держишь — едет непрерывно, с разгоном и торможением.

const ZOOM_EASE = 12; // чем больше — тем быстрее камера догоняет цель зума
const PAN_FRICTION = 3.2; // торможение инерции
const KEY_SPEED = 1400; // px/с при зажатой клавише (Shift ×2.2)
const KEY_ACCEL = 9;

export class Camera {
  private zoomTarget: number;
  private anchor = { x: 0, y: 0 };
  private vel = { x: 0, y: 0 };
  private keys = new Set<string>();
  private fast = false;
  private dragging = false;
  private lastPan = { x: 0, y: 0, t: 0 };
  private dragVel = { x: 0, y: 0 };
  private running = false;
  private last = 0;

  constructor(private cy: Core, el: HTMLElement) {
    this.zoomTarget = cy.zoom();
    cy.userZoomingEnabled(false); // колесо обрабатываем сами

    el.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
        // Щипок на тачпаде приходит как wheel с ctrlKey и мелкими шагами — усиливаем.
        const k = Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0032));
        const r = el.getBoundingClientRect();
        this.zoomTo(this.zoomTarget * k, { x: e.clientX - r.left, y: e.clientY - r.top });
      },
      { passive: false },
    );

    // Скорость перетаскивания меряем по сдвигам вида, пока зажата кнопка на фоне.
    // Звёзды не таскаются (autoungrabify), так что тянуть за звезду — тоже сдвиг карты.
    cy.on("tapstart", () => {
      this.dragging = true;
      this.vel = { x: 0, y: 0 };
      this.dragVel = { x: 0, y: 0 };
      const p = cy.pan();
      this.lastPan = { x: p.x, y: p.y, t: performance.now() };
    });
    cy.on("viewport", () => {
      if (!this.dragging) return;
      const p = cy.pan();
      const t = performance.now();
      const dt = Math.max(1, t - this.lastPan.t) / 1000;
      const vx = (p.x - this.lastPan.x) / dt;
      const vy = (p.y - this.lastPan.y) / dt;
      this.dragVel = { x: this.dragVel.x * 0.4 + vx * 0.6, y: this.dragVel.y * 0.4 + vy * 0.6 };
      this.lastPan = { x: p.x, y: p.y, t };
    });
    const release = () => {
      if (!this.dragging) return;
      this.dragging = false;
      // Если мышь остановилась перед отпусканием — инерции нет.
      if (performance.now() - this.lastPan.t < 90 && Math.hypot(this.dragVel.x, this.dragVel.y) > 150) {
        const cap = 4000;
        this.vel = { x: clamp(this.dragVel.x, -cap, cap), y: clamp(this.dragVel.y, -cap, cap) };
        this.kick();
      }
    };
    cy.on("tapend", release);
    window.addEventListener("mouseup", release);
  }

  /** Плавно приблизить/отдалить к точке (координаты на экране). */
  zoomTo(level: number, at?: { x: number; y: number }) {
    this.zoomTarget = clamp(level, this.cy.minZoom(), this.cy.maxZoom());
    this.anchor = at ?? { x: this.cy.width() / 2, y: this.cy.height() / 2 };
    this.cy.stop();
    this.kick();
  }

  zoomBy(k: number, at?: { x: number; y: number }) {
    this.zoomTo(this.zoomTarget * k, at);
  }

  /** Толчок: карта проезжает и мягко тормозит. */
  push(vx: number, vy: number) {
    this.vel = { x: this.vel.x + vx, y: this.vel.y + vy };
    this.kick();
  }

  key(k: "left" | "right" | "up" | "down", down: boolean, fast: boolean) {
    this.fast = fast;
    if (down) this.keys.add(k);
    else this.keys.delete(k);
    this.kick();
  }

  /** Сброс, когда вид меняет кто-то другой (вписать, фокус на звезде). */
  stop() {
    this.vel = { x: 0, y: 0 };
    this.keys.clear();
    this.zoomTarget = this.cy.zoom();
  }

  syncZoom() {
    this.zoomTarget = this.cy.zoom();
  }

  private kick() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const cy = this.cy;
    let active = false;

    // Зум: экспоненциально догоняем цель — быстро в начале, мягко в конце.
    const z = cy.zoom();
    if (Math.abs(this.zoomTarget - z) / z > 0.002) {
      const nz = z + (this.zoomTarget - z) * (1 - Math.exp(-ZOOM_EASE * dt));
      cy.zoom({ level: nz, renderedPosition: this.anchor });
      active = true;
    } else if (z !== this.zoomTarget) cy.zoom({ level: this.zoomTarget, renderedPosition: this.anchor });

    // Клавиши: скорость разгоняется к целевой.
    if (this.keys.size) {
      const s = KEY_SPEED * (this.fast ? 2.2 : 1);
      const tx = (this.keys.has("left") ? s : 0) - (this.keys.has("right") ? s : 0);
      const ty = (this.keys.has("up") ? s : 0) - (this.keys.has("down") ? s : 0);
      const a = 1 - Math.exp(-KEY_ACCEL * dt);
      this.vel.x += (tx - this.vel.x) * a;
      this.vel.y += (ty - this.vel.y) * a;
    } else if (!this.dragging) {
      const f = Math.exp(-PAN_FRICTION * dt);
      this.vel.x *= f;
      this.vel.y *= f;
    }
    if (!this.dragging && (Math.abs(this.vel.x) > 8 || Math.abs(this.vel.y) > 8)) {
      cy.panBy({ x: this.vel.x * dt, y: this.vel.y * dt });
      active = true;
    } else if (!this.keys.size) this.vel = { x: 0, y: 0 };

    if (active || this.keys.size) requestAnimationFrame(this.tick);
    else this.running = false;
  };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
