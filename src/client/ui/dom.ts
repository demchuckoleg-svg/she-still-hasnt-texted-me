type Child = Node | string | number | false | null | undefined;
type Props = Record<string, unknown>;

/** Builds an element. Text always goes in as text, so player names can never become markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') e.className = String(v);
    else if (k === 'style') e.style.cssText = String(v);
    else if (k === 'value') (e as HTMLInputElement).value = String(v);
    else e.setAttribute(k, v === true && !k.startsWith('aria-') ? '' : String(v));
  }
  for (const c of children) if (c !== false && c !== null && c !== undefined) e.append(typeof c === 'number' ? String(c) : c);
  return e;
}

/** Replaces an element's content, with the same rules as `h`. */
export function fill(e: HTMLElement, ...children: Child[]): void {
  e.replaceChildren(...h('div', {}, ...children).childNodes);
}

export const PLAYER_COLORS = [0xe8483f, 0x3f8cff, 0x5fd35a, 0xffc53a, 0xc06bff, 0xf4f1ea, 0x3ad6c4, 0xff7ab8];
export const cssColor = (slot: number) => `#${PLAYER_COLORS[slot % 8].toString(16).padStart(6, '0')}`;

/** Storage can be blocked (private windows, embedded pages); the game works without it. */
export const store = {
  get(area: 'local' | 'session', key: string): string | null {
    try {
      return (area === 'local' ? localStorage : sessionStorage).getItem(`cogfall:${key}`);
    } catch {
      return null;
    }
  },
  set(area: 'local' | 'session', key: string, value: string | null): void {
    try {
      const s = area === 'local' ? localStorage : sessionStorage;
      if (value === null) s.removeItem(`cogfall:${key}`);
      else s.setItem(`cogfall:${key}`, value);
    } catch {
      // Nothing to do: it just won't be remembered.
    }
  },
};
