import { CHASSIS, CHASSIS_IDS, COGS, cogValue, computeStats, comboWith, MODULE_GAIN, MODULES, TIERS, tierOf, WEAPON_GAIN, WEAPONS, type ChassisId, type CogId, type Loadout } from '../../shared/data/parts';
import { isBossWave, THEMES } from '../../shared/data/waves';
import { CODE_LENGTH, MAX_PLAYERS, type PrivateView, type PublicPlayer } from '../../shared/net/protocol';
import type { Station } from '../../shared/data/maps';
import { offerText, UPGRADE_TARGETS, upgradeLevel, weaponMilestone, type Offer } from '../../shared/sim/draft';
import { modeFor, SKIP_PAY, START_LIVES, type Mode } from '../../shared/sim/match';
import type { Sound } from '../audio';
import type { Session } from '../net/session';
import { partIcon } from '../render/partIcons';
import { cssColor, fill, h, store } from './dom';

const MODE_TEXT: Record<Mode, string> = {
  solo: 'Alone: survive as many waves as you can.',
  ffa: '2-4 players: free-for-all. Win enough rounds to take the match.',
  lives: `5+ players: duels, ${START_LIVES} lives each. Last one standing wins.`,
};

/** New cards ignore taps this long, so nobody picks one with a leftover fire tap. */
const CARD_GUARD = 450;
/** How long the camera stays on your robot while a new part flies on. */
const CLOSE_UP = 2300;
/** How long a wave introduces itself. */
const INTRO = 3400;

/** All menus and the fight's text. Redrawn from the session whenever it changes. */
export class Screens {
  chassis: ChassisId = 'automaton';
  private name: string;
  private code = '';
  private readonly panel = h('section', { class: 'panel side' });
  /** Part picker over the whole screen. */
  private readonly draft = h('section', { class: 'draft', 'aria-label': 'Pick a part', hidden: true });
  private cardsAt = 0;
  private shownOffers = '';
  private showUntil = 0;
  private worn: Loadout | null = null;
  private readonly money = h('div', { class: 'money', hidden: true });
  private shownScrap: number | null = null;
  private introUntil = 0;
  private introWave = 0;
  private readonly hud = h('div', { class: 'hud', role: 'status' });
  private readonly mute: HTMLElement;
  private readonly strip = h('div', { class: 'strip' });
  private readonly banner = h('div', { class: 'banner', role: 'status' });
  private readonly notice = h('div', { class: 'panel notice', role: 'alert' });
  private readonly timer = h('i', {});
  private drawn = '';
  private shownPhase = '';
  private station: Station | null = null;
  /** Closed the betting table, which covers the sticks on a phone. Walking off reopens it. */
  private shut = false;
  /** Buy or bet box for the stall you are standing at. */
  private readonly counter = h('section', { class: 'panel counter', hidden: true });
  private counterKey = '';

  constructor(app: HTMLElement, private readonly s: Session, sound: Sound) {
    this.name = store.get('local', 'name') ?? '';
    const saved = store.get('local', 'chassis') as ChassisId | null;
    if (saved && CHASSIS_IDS.includes(saved)) this.chassis = saved;
    this.code = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().slice(0, CODE_LENGTH);
    const rotate = h('div', { class: 'rotate' }, h('p', {}, 'Turn your phone sideways for the best view'),
      h('button', { onclick: () => rotate.remove() }, 'Play upright'));
    const mute = this.mute = h('button', { class: 'mute quiet', 'aria-pressed': sound.muted, onclick: () => {
      sound.toggle();
      label();
    } });
    const label = () => {
      mute.textContent = sound.muted ? 'Sound off' : 'Sound on';
      mute.setAttribute('aria-pressed', String(sound.muted));
    };
    label();
    app.append(this.money, mute, this.strip, this.hud, this.banner, this.counter, this.panel, this.draft, this.notice, rotate);
    window.addEventListener('keydown', (e) => {
      if (!this.picking || e.repeat || e.target instanceof HTMLInputElement) return;
      const index = ['1', '2', '3', '4', '5', '6'].indexOf(e.key);
      if (index >= 0) this.take(index);
      else if (e.key.toLowerCase() === 'r') this.s.send({ t: 'reroll' });
      else if (e.key.toLowerCase() === 'x') this.pass();
    });
    // Any press cuts the close-up short.
    const hurry = () => {
      if (this.showing && this.showUntil - performance.now() < CLOSE_UP - 350) this.showUntil = 0;
    };
    window.addEventListener('pointerdown', hurry);
    window.addEventListener('keydown', (e) => !e.repeat && hurry());
  }

  private save(): void {
    store.set('local', 'name', this.name);
    store.set('local', 'chassis', this.chassis);
  }

  /** Rebuilds whatever changed. Cheap to call on every message. */
  refresh(): void {
    const { s } = this;
    const m = s.match;
    const me = m?.players.find((p) => p.slot === s.slot);
    this.noticeParts(me);
    const showing = this.showing;
    const picking = Boolean(!showing && m && me?.inHub && s.you && s.you.picksLeft > 0);
    const inFight = m !== null && m.phase !== 'podium';
    // Skip identical redraws, so a tap never lands on a button that is being replaced.
    const key = JSON.stringify([s.status, s.error, s.lobby, m && { ...m, left: 0 }, s.you, s.slot, this.chassis, showing]);
    if (key === this.drawn) return;
    this.drawn = key;

    this.notice.hidden = s.status !== 'reconnecting' && s.status !== 'connecting';
    fill(this.notice, s.status === 'reconnecting' ? 'Connection lost. Getting you back in...' : 'Connecting...');
    this.panel.hidden = inFight || (!m && !s.lobby && s.status === 'reconnecting');
    this.draft.hidden = !picking;
    this.hud.hidden = this.strip.hidden = !m || m.phase === 'podium' || picking || showing;
    this.mute.hidden = picking || showing;
    this.drawMoney(me && inFight ? me.scrap : null, picking);
    this.banner.hidden = !showing;
    this.banner.classList.toggle('low', showing);

    if (m?.phase === 'podium') this.podium();
    else if (!m && s.lobby) this.lobby();
    else if (!m) this.home();
    const phase = m?.phase ?? (s.lobby ? 'lobby' : 'home');
    if (phase !== this.shownPhase) this.panel.scrollTop = 0;
    this.shownPhase = phase;
    if (m) this.scoreboard();
    if (picking) this.workshop();
    if (inFight) this.fightText();
    if (m?.phase === 'wave' && m.wave !== this.introWave && !me?.inHub) this.introUntil = performance.now() + INTRO;
    if (m) this.introWave = m.phase === 'podium' ? 0 : m.wave;
  }

  /** Player list, sound button and headline, on screen. */
  get cornerBoxes(): DOMRect[] {
    return [this.strip, this.mute, this.hud, this.money].map((e) => e.getBoundingClientRect());
  }

  /** The camera is on your robot. */
  get showing(): boolean {
    return this.showUntil > 0;
  }

  /** Something other than the fight has your attention. */
  get busy(): boolean {
    return this.picking || this.showing;
  }

  /** Starts a close-up when your own build changes in the hub. */
  private noticeParts(me: PublicPlayer | undefined): void {
    const before = this.worn;
    this.worn = me?.inHub ? me.loadout : null;
    if (!me?.inHub) this.showUntil = 0;
    if (!before || !this.worn || JSON.stringify(before) === JSON.stringify(this.worn)) return;
    const now = this.worn;
    const module = now.modules.find((m, i) => m && JSON.stringify(m) !== JSON.stringify(before.modules[i]));
    const cog = (Object.keys(now.cogs) as CogId[]).find((id) => now.cogs[id]!.length !== (before.cogs[id]?.length ?? 0));
    const [name, note] = now.weapon !== before.weapon || now.weaponLevel !== before.weaponLevel ? [WEAPONS[now.weapon].name, `Level ${now.weaponLevel}`]
      : module ? [MODULES[module.id].name, `Level ${module.level}`]
        : cog ? [COGS[cog].name, COGS[cog].text(cogValue(now, cog))] : ['', ''];
    this.showUntil = performance.now() + CLOSE_UP;
    delete this.banner.dataset.wave;
    fill(this.banner, h('h2', {}, name), h('p', {}, note));
  }

  /** Always in the corner; changes float past so you notice what paid. */
  private drawMoney(scrap: number | null, covered: boolean): void {
    this.money.hidden = scrap === null || covered;
    const change = covered || scrap === null || this.shownScrap === null ? 0 : scrap - this.shownScrap;
    this.shownScrap = scrap;
    if (scrap === null || (!change && !covered && this.money.childNodes.length)) return;
    fill(this.money, h('b', {}, String(scrap)), ' scrap', change !== 0 && h('i', { class: change > 0 ? 'up' : 'down' }, `${change > 0 ? '+' : ''}${change}`));
  }

  get picking(): boolean {
    return !this.draft.hidden;
  }

  /** Per-frame bits: countdown, the race strip and the stall you are at. */
  frame(now: number, station: Station | null): void {
    if (station !== this.station) this.shut = false;
    this.station = station;
    if (this.showUntil && now > this.showUntil) this.showUntil = 0;
    if (!this.showing && this.banner.classList.contains('low')) this.refresh();
    this.drawCounter();
    this.drawIntro(now);
    const { deadline, match } = this.s;
    const text = deadline === null || !match ? '' : String(Math.max(0, Math.ceil((deadline - now) / 1000)));
    if (this.timer.textContent !== text) this.timer.textContent = text;
    if (match?.phase === 'wave') {
      for (const [slot, hp, bots] of this.s.rivals) {
        const row = this.strip.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
        if (!row) continue;
        row.style.setProperty('--hp', String(hp));
        const left = row.querySelector('em');
        const label = bots < 0 ? 'in the hub' : hp <= 0 ? 'down' : bots ? `${bots} left` : 'clear';
        if (left && left.textContent !== label) left.textContent = label;
      }
    }
  }

  // ---- Menus -------------------------------------------------------------

  private chassisRow(pick: (c: ChassisId) => void): HTMLElement {
    return h('div', { class: 'choices' }, ...CHASSIS_IDS.map((id) =>
      h('button', {
        'aria-pressed': this.chassis === id, title: CHASSIS[id].blurb,
        onclick: () => {
          this.chassis = id;
          this.save();
          pick(id);
          this.refresh();
        },
      }, CHASSIS[id].name)));
  }

  private home(): void {
    const { s } = this;
    const name = h('input', {
      id: 'name', maxlength: 14, value: this.name, placeholder: 'Your name', autocomplete: 'off', spellcheck: 'false',
      oninput: () => {
        this.name = name.value;
        this.save();
      },
    });
    const code = h('input', {
      id: 'code', class: 'code', maxlength: CODE_LENGTH, value: this.code, placeholder: 'CODE', autocomplete: 'off',
      autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Room code',
      oninput: () => {
        this.code = code.value = code.value.toUpperCase().replace(/[^A-Z]/g, '');
      },
    });
    const join = (e: Event) => {
      e.preventDefault();
      if (this.code.length === CODE_LENGTH) s.join(this.code, this.name, this.chassis);
      else code.focus();
    };
    fill(this.panel,
      h('h1', {}, 'Cogfall'),
      s.error ? h('p', { class: 'bad', role: 'alert' }, s.error) : h('p', { class: 'extra' }, 'Fight bots, bolt on parts, then wreck your friends.'),
      h('label', { for: 'name' }, 'Name'), name,
      this.chassisRow(() => {}),
      h('p', { class: 'extra' }, CHASSIS[this.chassis].blurb),
      h('form', { class: 'pair', onsubmit: join }, code, h('button', { type: 'submit' }, 'Join room')),
      h('button', { class: 'go', onclick: () => s.create(this.name, this.chassis) }, 'Create room'),
      h('button', { class: 'quiet', onclick: () => s.startPractice(this.name, this.chassis) }, 'Practice against AI'),
    );
  }

  private lobby(): void {
    const { s } = this;
    const l = s.lobby!;
    const host = l.host === s.slot;
    const mode = modeFor(l.seats.length);
    const invite = h('button', {
      onclick: async () => {
        const url = `${location.origin}${location.pathname}?room=${l.code}`;
        const phone = window.matchMedia('(pointer: coarse)').matches;
        try {
          if (phone && navigator.share) await navigator.share({ title: 'Cogfall', url });
          else {
            await navigator.clipboard.writeText(url);
            invite.textContent = 'Copied';
          }
        } catch (err) {
          // Closing the share sheet is fine; a blocked clipboard needs the link shown instead.
          if ((err as Error).name !== 'AbortError') invite.textContent = url;
        }
      },
    }, 'Invite link');
    const step = (label: string, value: string, change: (d: number) => void) =>
      h('div', { class: 'row' },
        h('button', { onclick: () => change(-1), disabled: !host, 'aria-label': `Less: ${label}` }, '-'),
        h('div', {}, h('small', {}, label), h('strong', {}, value)),
        h('button', { onclick: () => change(1), disabled: !host, 'aria-label': `More: ${label}` }, '+'));
    const set = l.settings;
    fill(this.panel,
      s.practice
        ? h('h1', {}, 'Practice')
        : h('div', { class: 'pair head' }, h('h1', { class: 'roomcode', 'aria-label': `Room code ${l.code}` }, l.code), invite),
      h('ul', { class: 'seats' }, ...l.seats.map((p) => h('li', { style: `--c:${cssColor(p.slot)}` },
        h('span', {}, p.name + (p.slot === s.slot ? ' (you)' : p.slot === l.host ? ' (host)' : '')),
        h('small', {}, CHASSIS[p.chassis].name),
        host && p.ai && h('button', { 'aria-label': `Remove ${p.name}`, onclick: () => s.send({ t: 'removeAi', slot: p.slot }) }, 'x')))),
      this.chassisRow((chassis) => s.send({ t: 'chassis', chassis })),
      h('p', { class: 'mode' }, MODE_TEXT[mode]),
      mode === 'ffa' && h('div', { class: 'rules' },
        step('Wins needed', String(set.wins), (d) => s.send({ t: 'settings', settings: { ...set, wins: set.wins + d } })),
        step('Waves per round', set.waves ? String(set.waves) : 'Speeds up', (d) =>
          s.send({ t: 'settings', settings: { ...set, waves: set.waves + d } }))),
      host
        ? h('div', { class: 'pair' },
          h('button', { onclick: () => s.send({ t: 'addAi' }), disabled: l.seats.length >= MAX_PLAYERS }, 'Add AI'),
          h('button', { class: 'go', onclick: () => s.send({ t: 'start' }) }, 'Start'))
        : h('p', { class: 'wait' }, 'Waiting for the host to start'),
      h('button', { class: 'quiet', onclick: () => s.leave() }, 'Leave'),
    );
  }

  // ---- Workshop ----------------------------------------------------------

  private take(index: number): void {
    if (performance.now() - this.cardsAt < CARD_GUARD || !this.s.you?.offers[index]) return;
    this.s.send({ t: 'pick', index });
  }

  private offerCard(o: Offer, index: number, me: PublicPlayer): HTMLElement {
    const text = offerText(me.loadout, o);
    const tier = o.kind === 'cog' && COGS[o.id].fixed ? 1 : tierOf(o.q);
    const icon = partIcon(o);
    const combo = comboWith(me.loadout, o.id);
    return h('button', { class: `card ${o.kind} tier${tier}`, style: `--i:${index}`, onclick: () => this.take(index) },
      h('small', {}, h('span', {}, text.tag), h('b', {}, TIERS[tier].name)),
      h('div', { class: 'art' }, icon && h('img', { src: icon, alt: '' })),
      h('strong', {}, text.name, o.kind !== 'cog' && h('b', {}, ` Lv ${o.level}`)),
      h('p', {}, text.blurb),
      combo ? h('em', { class: 'combo' }, `Combo with ${combo}`) : null,
      h('em', {}, text.detail));
  }

  private pass(): void {
    if (performance.now() - this.cardsAt >= CARD_GUARD) this.s.send({ t: 'skip' });
  }

  /** Name and warning for the next fight, so you can build for it. */
  private nextUp(): HTMLElement {
    const m = this.s.match!;
    const player = (slot: number) => m.players.find((p) => p.slot === slot)?.name ?? '';
    const theme = THEMES[m.nextTheme];
    const [title, hint] = m.duel ? [`${player(m.duel.a)} vs ${player(m.duel.b)}`, `Then: ${theme.name}`]
      : m.ffaNext && m.phase === 'workshop' ? ['Free-for-all', 'Everyone against everyone']
        : [theme.name, theme.hint];
    return h('div', { class: `next ${theme.boss && !m.duel ? 'boss' : ''}` }, h('small', {}, 'Next fight'), h('b', {}, title), h('span', {}, hint));
  }

  private workshop(): void {
    const { s } = this;
    const you = s.you!;
    const me = s.match!.players.find((p) => p.slot === s.slot)!;
    const offers = JSON.stringify([you.offers, you.picksLeft]);
    const fresh = offers !== this.shownOffers;
    if (fresh) this.cardsAt = performance.now();
    this.shownOffers = offers;
    const more = you.picksLeft - 1;
    fill(this.draft,
      h('header', {},
        h('div', {}, h('h2', {}, 'Pick a part'), more > 0 && h('small', {}, `+${more} more after this`)),
        this.nextUp(),
        h('div', { class: 'purse' }, h('b', {}, `${me.scrap} scrap`), this.timer)),
      h('div', { class: `cards ${fresh ? 'fresh' : ''}` }, ...you.offers.map((o, i) => this.offerCard(o, i, me))),
      h('footer', {},
        this.gear(me),
        h('button', { class: 'quiet', onclick: () => this.pass() }, `Skip (+${SKIP_PAY})`),
        h('button', { class: 'reroll', disabled: me.scrap < you.rerollCost, onclick: () => s.send({ t: 'reroll' }) }, `Reroll (${you.rerollCost})`)),
    );
  }

  /** Everything a robot wears. Tap or hover a part to read what it does. */
  private gear(p: PublicPlayer): HTMLElement {
    const l = p.loadout;
    const stats = computeStats(l, this.s.match?.wave);
    const about = h('p', { class: 'about', 'aria-live': 'polite' }, `${stats.maxHp} health. Tap a part to see what it does.`);
    const chip = (kind: string, name: string, value: string, text: string) => {
      const show = () => {
        about.textContent = `${name}: ${text}`;
        list.querySelectorAll('button').forEach((e) => e.setAttribute('aria-pressed', String(e === b)));
      };
      const b = h('button', { class: kind, 'aria-pressed': false, onclick: show, onpointerenter: show }, name, value && h('b', {}, ` ${value}`));
      return h('li', {}, b);
    };
    const second = (v: number) => `${Math.round(v * 10) / 10} s`;
    const damage = Math.round(stats.damage * 10) / 10;
    const list = h('ul', {},
      chip('weapon', WEAPONS[l.weapon].name, `Lv ${l.weaponLevel}`,
        `${stats.pellets > 1 ? `${stats.pellets} x ` : ''}${damage} damage, ${stats.charges} charges. ${WEAPONS[l.weapon].blurb}`),
      ...l.modules.map((m, i) => m && chip('module', MODULES[m.id].name, `Lv ${m.level}`,
        `${MODULES[m.id].blurb} ${Math.round((stats.modules[i]!.power / MODULES[m.id].power - 1) * 100)}% stronger than new, ${second(stats.modules[i]!.cooldown)} recharge.`)),
      ...(Object.entries(l.cogs) as [CogId, number[]][]).map(([id, rolls]) =>
        chip('cog', COGS[id].name, rolls.length > 1 ? `x${rolls.length}` : '', COGS[id].text(cogValue(l, id)))));
    return h('div', { class: 'gear', 'aria-label': `What ${p.name} is wearing` }, list, about);
  }

  /** What the stall offers. Rebuilt only when something on it changed. */
  private drawCounter(): void {
    const { s, station } = this;
    const m = s.match;
    const you = s.you;
    const me = m?.players.find((p) => p.slot === s.slot);
    const open = m && you && me?.inHub && you.picksLeft === 0 && station && !this.showing && !this.shut;
    const fighters = m?.duel ? m.players.filter((p) => p.slot === m.duel!.a || p.slot === m.duel!.b).map((p) => p.loadout) : null;
    const key = open ? JSON.stringify([station.kind, fighters, me.scrap, you, me.loadout, m.duel, me.ready, m.phase, m.nextTheme, m.ffaNext]) : '';
    if (key === this.counterKey) return;
    this.counterKey = key;
    this.counter.hidden = !open;
    this.counter.classList.toggle('wide', Boolean(open && station.kind === 'bookie' && m.duel));
    if (!open) return;
    const head = (title: string) => h('h2', {}, title);
    if (station.kind === 'parts') {
      fill(this.counter, head('Extra part'), h('p', {}, 'Choose one more part. Each one costs more than the last.'),
        h('button', { class: 'go', disabled: me.scrap < you.partCost, onclick: () => s.send({ t: 'buyPart' }) }, `Buy for ${you.partCost}`));
    } else if (station.kind === 'forge') fill(this.counter, head('Upgrades'), this.forge(me, you), this.lifeRow(me, you, m.mode));
    else if (station.kind === 'gate') fill(this.counter, h('p', { class: 'wait' }, m.phase === 'wave' ? 'Ready. Others are still fighting.' : 'Ready. Waiting for the others.'));
    else if (m.duel) this.duel();
    else fill(this.counter, h('p', { class: 'wait' }, m.mode === 'lives' ? 'Bets open when everyone is back.' : 'No duels with this few players.'));
  }

  private forge(me: PublicPlayer, you: PrivateView): HTMLElement {
    const l = me.loadout;
    return h('div', { class: 'forge' }, ...UPGRADE_TARGETS.map((target, i) => {
      const part = target === 'weapon' ? { kind: 'weapon' as const, id: l.weapon } : l.modules[target] && { kind: 'module' as const, id: l.modules[target].id };
      if (!part) return h('div', { class: 'slot empty' }, 'No ability here yet');
      const name = part.kind === 'weapon' ? WEAPONS[part.id].name : MODULES[part.id].name;
      const level = upgradeLevel(l, target);
      const cost = you.upgradeCosts[i];
      const icon = partIcon(part);
      const gain = part.kind === 'weapon' ? `+${Math.round(WEAPON_GAIN * 100)}% damage${weaponMilestone((level ?? 0) + 1)}` : `+${Math.round(MODULE_GAIN * 100)}% stronger, recharges faster`;
      return h('button', { class: `slot ${part.kind}`, disabled: cost === null || me.scrap < cost, onclick: () => this.s.send({ t: 'upgrade', target }) },
        icon && h('img', { src: icon, alt: '' }),
        h('span', {}, h('b', {}, name), h('small', {}, `Lv ${level} to ${(level ?? 0) + 1}: ${gain}`)),
        h('strong', {}, String(cost)));
    }));
  }

  private lifeRow(me: PublicPlayer, you: PrivateView, mode: Mode): HTMLElement | null {
    if (mode === 'ffa') return null;
    return h('button', { class: 'slot life', disabled: you.boughtLife || me.scrap < you.lifeCost, onclick: () => this.s.send({ t: 'buyLife' }) },
      h('span', {}, h('b', {}, 'Extra life'), h('small', {}, you.boughtLife ? 'Sold out, one each' : 'One per match')),
      h('strong', {}, you.boughtLife ? 'Sold' : String(you.lifeCost)));
  }

  /** The wave's name and its warning, while everyone is still frozen. */
  private drawIntro(now: number): void {
    const m = this.s.match;
    if (!this.introUntil) return;
    const on = m?.phase === 'wave' && now < this.introUntil;
    if (on === !this.banner.hidden && this.banner.dataset.wave === String(m?.wave)) return;
    if (!on) {
      this.introUntil = 0;
      if (this.banner.dataset.wave) this.banner.hidden = true;
      delete this.banner.dataset.wave;
      return;
    }
    const theme = THEMES[m.theme];
    this.banner.dataset.wave = String(m.wave);
    this.banner.hidden = false;
    fill(this.banner, h('h2', { style: `color:${theme.boss ? '#ff8a75' : '#ffe08a'}` }, theme.name), h('p', {}, theme.hint));
  }

  private duel(): void {
    const { s } = this;
    const m = s.match!;
    const d = m.duel!;
    const you = s.you;
    const me = m.players.find((p) => p.slot === s.slot);
    const canBet = you && me && !me.out && s.slot !== d.a && s.slot !== d.b;
    const max = you?.maxBet ?? 0;
    const side = (slot: number, odds: number) => {
      const p = m.players.find((q) => q.slot === slot)!;
      const stakes = [...new Set([Math.floor(max / 2), max])].filter((n) => n > 0);
      return h('div', { class: 'fighter', style: `--c:${cssColor(slot)}` },
        h('strong', {}, p.name), this.gear(p),
        canBet && h('div', { class: 'bets' }, h('small', {}, `Pays x${odds}`), ...stakes.map((n) =>
          h('button', {
            'aria-pressed': you.bet?.on === slot && you.bet.amount === n,
            onclick: () => s.send({ t: 'bet', on: slot, amount: n }),
          }, `Bet ${n}`))));
    };
    fill(this.counter,
      h('div', { class: 'top' }, h('h2', {}, 'Next duel'), h('button', { class: 'quiet', onclick: () => { this.shut = true; } }, 'Close')),
      h('div', { class: 'versus' }, side(d.a, d.oddsA), side(d.b, d.oddsB)),
      h('p', {}, you?.bet
        ? `You have ${you.bet.amount} on ${m.players.find((p) => p.slot === you.bet!.on)?.name}. Hidden until the fight.`
        : canBet && max === 0 ? 'No scrap to bet yet.' : 'The loser drops a life.'),
    );
  }

  // ---- During fights -----------------------------------------------------

  private scoreboard(): void {
    const m = this.s.match!;
    const wave = m.phase === 'wave';
    fill(this.strip, ...m.players.map((p) => {
      const pips = m.mode === 'ffa' ? `${p.wins}/${m.winsNeeded}` : p.out ? 'out' : `${p.lives} ${p.lives === 1 ? 'life' : 'lives'}`;
      return h('div', {
        'data-slot': p.slot, class: `${p.out ? 'out' : ''} ${wave && !p.out ? 'race' : ''}`, style: `--c:${cssColor(p.slot)};--hp:1`,
      }, h('span', {}, p.slot === this.s.slot ? 'You' : p.name), h('b', {}, p.connected ? pips : 'offline'), wave && !p.out && h('em', {}, ''));
    }));
    const names = (slot: number) => m.players.find((p) => p.slot === slot)?.name ?? '';
    const next = THEMES[m.nextTheme];
    const title = m.phase === 'wave' ? `${isBossWave(m.wave) ? 'Boss wave' : 'Wave'} ${m.wave}: ${THEMES[m.theme].name}`
      : m.phase === 'workshop' ? (m.duel ? `Next: ${names(m.duel.a)} vs ${names(m.duel.b)}` : m.ffaNext ? 'Next: free-for-all' : `Next: ${next.name}`)
        : m.phase === 'ffa' ? `Free-for-all ${m.round}`
          : m.duel ? `${names(m.duel.a)} vs ${names(m.duel.b)}` : `Round ${m.round}`;
    const me = m.players.find((p) => p.slot === this.s.slot);
    const early = me?.inHub && m.phase === 'wave';
    const warning = !me?.inHub || m.phase === 'results' || (m.ffaNext && m.phase === 'workshop') ? ''
      : m.duel ? `Wave after that: ${next.name}` : early ? `Next wave: ${next.name}. ${next.hint}` : next.hint;
    fill(this.hud, h('b', {}, early ? 'The hub' : title), this.timer, warning && h('small', { class: next.boss ? 'boss' : '' }, warning));
  }

  private fightText(): void {
    const { s } = this;
    const m = s.match!;
    const name = (slot: number) => (slot === s.slot ? 'You' : (m.players.find((p) => p.slot === slot)?.name ?? ''));
    if (m.phase !== 'results' || !m.result) return;
    const r = m.result;
    const lines: string[] = [];
    if (r.jackpot) lines.push('Jackpot! Every bet was against them.');
    const earned = r.pay.find((p) => p.slot === s.slot);
    if (earned) lines.push(`You earned ${earned.amount} scrap`);
    else if (r.kind === 'duel') lines.push(`${name(r.winner)} earned ${r.pay.find((p) => p.slot === r.winner)?.amount ?? 0} scrap and an extra part`);
    const mine = r.bets.find((b) => b.slot === s.slot);
    if (mine) lines.push(mine.gain > 0 ? `Your bet paid ${mine.gain} scrap` : `You lost ${-mine.gain} scrap`);
    for (const slot of r.lostLife) {
      const left = m.players.find((p) => p.slot === slot)?.lives ?? 0;
      const who = name(slot);
      lines.push(left > 0 ? `${who} lost a life, ${left} left` : `${who} ${slot === s.slot ? 'are' : 'is'} out`);
    }
    this.banner.hidden = false;
    fill(this.banner,
      h('h2', { style: `color:${cssColor(r.winner)}` }, `${name(r.winner)} ${r.winner === s.slot ? 'win' : 'wins'}`),
      ...lines.map((t) => h('p', {}, t)),
    );
  }

  private podium(): void {
    const { s } = this;
    const m = s.match!;
    const order = [...m.players].sort((a, b) =>
      Number(b.slot === m.winner) - Number(a.slot === m.winner) || (m.mode === 'ffa' ? b.wins - a.wins : (a.out ? a.outAt : 99) < (b.out ? b.outAt : 99) ? 1 : -1));
    const won = m.winner === s.slot;
    fill(this.panel,
      h('h1', {}, m.mode === 'solo' ? `Wave ${m.wave}` : won ? 'You win!' : `${order[0].name} wins`),
      h('p', {}, m.mode === 'solo' ? 'That is how far you got.' : won ? 'Finest machine in the foundry.' : 'Your next build will be meaner.'),
      h('ul', { class: 'seats' }, ...order.map((p, i) => h('li', { style: `--c:${cssColor(p.slot)}` },
        h('span', {}, `${i + 1}. ${p.name}`), h('small', {}, m.mode === 'ffa' ? `${p.wins} ${p.wins === 1 ? 'win' : 'wins'}` : WEAPONS[p.loadout.weapon].name)))),
      s.lobby?.host === s.slot
        ? h('button', { class: 'go', onclick: () => s.send({ t: 'again' }) }, 'Play again')
        : h('p', { class: 'wait' }, 'Waiting for the host to play again'),
      h('button', { class: 'quiet', onclick: () => s.leave() }, 'Leave'),
    );
  }
}
