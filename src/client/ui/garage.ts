import { CHASSIS, type ChassisId, type Loadout, type ModuleId, type WeaponId } from '../../shared/data/parts';

export const PLAYER_COLORS = [0xe8483f, 0x3f8cff, 0x5fd35a, 0xffc53a, 0xc06bff, 0xff8a3a, 0x3ad6c4, 0xff7ab8];

const WEAPON_NAMES: Record<WeaponId, string> = { rivet: 'Rivet Scattergun', arc: 'Arc Coil', saw: 'Ricochet Saw' };
const MODULE_NAMES: Record<ModuleId, string> = { shield: 'Shield', turret: 'Turret', hook: 'Hook', tesla: 'Shockwave' };

const CHASSIS_IDS = Object.keys(CHASSIS) as ChassisId[];
const WEAPON_IDS = Object.keys(WEAPON_NAMES) as WeaponId[];
const MODULE_IDS: (ModuleId | null)[] = [null, 'shield', 'turret', 'hook', 'tesla'];

export interface GarageChoice {
  loadout: Loadout;
  color: number;
}

/** Step 1 style preview: swap parts and see them bolt on. */
export function createGarage(
  parent: HTMLElement,
  choice: GarageChoice,
  onChange: () => void,
  onPlay: () => void,
): HTMLElement {
  const el = document.createElement('section');
  el.className = 'panel garage';
  el.innerHTML = '<h1>Cogfall</h1><p>Look and feel preview. In the preview fight, every build fires the rivet gun.</p>';
  const refreshers: (() => void)[] = [];

  const row = <T>(label: string, options: readonly T[], get: () => T, set: (v: T) => void, name: (v: T) => string) => {
    const r = document.createElement('div');
    r.className = 'row';
    const text = document.createElement('div');
    const show = () => {
      text.innerHTML = `<small>${label}</small><strong>${name(get())}</strong>`;
    };
    const shift = (d: number, glyph: string, title: string) => {
      const b = document.createElement('button');
      b.textContent = glyph;
      b.setAttribute('aria-label', `${title} ${label.toLowerCase()}`);
      b.onclick = () => {
        set(options[(options.indexOf(get()) + d + options.length) % options.length]);
        refreshers.forEach((f) => f());
        onChange();
      };
      return b;
    };
    r.append(shift(-1, '<', 'Previous'), text, shift(1, '>', 'Next'));
    refreshers.push(show);
    el.append(r);
  };

  const l = choice.loadout;
  row('Chassis', CHASSIS_IDS, () => l.chassis, (v) => (l.chassis = v), (v) => CHASSIS[v].name);
  row('Weapon', WEAPON_IDS, () => l.weapon, (v) => (l.weapon = v), (v) => WEAPON_NAMES[v]);
  row('Shoulder module', MODULE_IDS, () => l.moduleA, (v) => (l.moduleA = v), (v) => (v ? MODULE_NAMES[v] : 'Empty'));
  row('Back module', MODULE_IDS, () => l.moduleB, (v) => (l.moduleB = v), (v) => (v ? MODULE_NAMES[v] : 'Empty'));
  row('Cogs', [0, 2, 4, 6], () => l.cogs, (v) => (l.cogs = v), String);

  const swatches = document.createElement('div');
  swatches.className = 'swatches';
  PLAYER_COLORS.forEach((c, i) => {
    const b = document.createElement('button');
    b.style.background = `#${c.toString(16).padStart(6, '0')}`;
    b.setAttribute('aria-label', `Player colour ${i + 1}`);
    refreshers.push(() => b.setAttribute('aria-pressed', String(choice.color === c)));
    b.onclick = () => {
      choice.color = c;
      refreshers.forEach((f) => f());
      onChange();
    };
    swatches.append(b);
  });
  el.append(swatches);

  const go = document.createElement('button');
  go.className = 'go';
  go.textContent = 'Fight bots';
  go.onclick = onPlay;
  el.append(go);
  refreshers.forEach((f) => f());
  parent.append(el);
  return el;
}
