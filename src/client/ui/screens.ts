import { CHASSIS, CHASSIS_IDS, computeStats, MAX_LEVEL, MODULES, WEAPONS, type ChassisId } from '../../shared/data/parts';
import { CODE_LENGTH, MAX_PLAYERS, type PublicPlayer } from '../../shared/net/protocol';
import type { Station } from '../../shared/data/maps';
import { offerText, type Offer } from '../../shared/sim/draft';
import { isBossWave, modeFor, PRICES, START_LIVES, type Mode } from '../../shared/sim/match';
import type { Sound } from '../audio';
import type { Session } from '../net/session';
import { cssColor, fill, h, store } from './dom';

const MODE_TEXT: Record<Mode, string> = {
  solo: 'Alone: survive as many waves as you can.',
  ffa: '2-4 players: free-for-all. Win enough rounds to take the match.',
  lives: `5+ players: duels, ${START_LIVES} lives each. Last one standing wins.`,
};

/** All menus and the fight's text. Redrawn from the session whenever it changes. */
export class Screens {
  chassis: ChassisId = 'automaton';
  private name: string;
  private code = '';
  private readonly panel = h('section', { class: 'panel side' });
  private readonly hud = h('div', { class: 'hud', role: 'status' });
  private readonly mute: HTMLElement;
  private readonly strip = h('div', { class: 'strip' });
  private readonly banner = h('div', { class: 'banner', role: 'status' });
  private readonly notice = h('div', { class: 'panel notice', role: 'alert' });
  private readonly timer = h('i', {});
  private drawn = '';
  private shownPhase = '';
  private station: Station | null = null;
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
    app.append(mute, this.strip, this.hud, this.banner, this.counter, this.panel, this.notice, rotate);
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
    const picking = Boolean(m && me?.inHub && s.you && s.you.picksLeft > 0);
    const inFight = m !== null && m.phase !== 'podium';
    // Skip identical redraws, so a tap never lands on a button that is being replaced.
    const key = JSON.stringify([s.status, s.error, s.lobby, m && { ...m, left: 0 }, s.you, s.slot, this.chassis]);
    if (key === this.drawn) return;
    this.drawn = key;

    this.notice.hidden = s.status !== 'reconnecting' && s.status !== 'connecting';
    fill(this.notice, s.status === 'reconnecting' ? 'Connection lost. Getting you back in...' : 'Connecting...');
    this.panel.hidden = (inFight && !picking) || (!m && !s.lobby && s.status === 'reconnecting');
    this.hud.hidden = !m || m.phase === 'podium';
    this.strip.hidden = !m || m.phase === 'podium';
    this.banner.hidden = true;

    if (m?.phase === 'podium') this.podium();
    else if (picking) this.workshop();
    else if (!m && s.lobby) this.lobby();
    else if (!m) this.home();
    const phase = picking ? 'pick' : m?.phase ?? (s.lobby ? 'lobby' : 'home');
    if (phase !== this.shownPhase) this.panel.scrollTop = 0;
    this.shownPhase = phase;
    this.hud.classList.toggle('beside', !this.panel.hidden);
    if (m) this.scoreboard();
    if (inFight) this.fightText();
  }

  /** Player list and sound button, on screen. */
  get cornerBoxes(): DOMRect[] {
    return [this.strip, this.mute].map((e) => e.getBoundingClientRect());
  }

  get panelOpen(): boolean {
    return !this.panel.hidden;
  }

  /** Per-frame bits: countdown, the race strip and the stall you are at. */
  frame(now: number, station: Station | null): void {
    this.station = station;
    this.drawCounter();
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

  private offerCard(o: Offer, index: number, me: PublicPlayer): HTMLElement {
    const text = offerText(o);
    const l = me.loadout;
    const swap = o.kind === 'weapon' && o.id !== l.weapon;
    const upgrade = o.level > 1 && !swap && !(o.kind === 'module' && o.replaces);
    const tag = swap ? `Replaces ${WEAPONS[l.weapon].name}`
      : o.kind === 'module' && o.replaces ? `Replaces ${MODULES[o.replaces].name}`
        : o.kind === 'cog' ? 'Cog' : o.kind === 'module' ? 'Ability' : 'Weapon';
    const effect = o.kind === 'weapon' && upgrade
      ? `+22% damage${o.level === MAX_LEVEL ? ', plus a weapon bonus' : ''}`
      : o.kind === 'module' && upgrade ? 'Stronger and recharges faster' : text.blurb;
    return h('button', { class: `card ${o.kind}`, onclick: () => this.s.send({ t: 'pick', index }) },
      h('small', {}, tag, h('b', {}, `Lv ${o.level}`)), h('strong', {}, text.name), h('span', {}, effect));
  }

  private workshop(): void {
    const { s } = this;
    const m = s.match!;
    const you = s.you!;
    const me = m.players.find((p) => p.slot === s.slot)!;
    fill(this.panel,
      h('div', { class: 'pair head' }, h('h2', {}, you.picksLeft > 1 ? `Pick ${you.picksLeft} parts` : 'Pick a part'), h('p', { class: 'scrap' }, `${me.scrap} scrap`)),
      h('div', { class: 'cards' }, ...you.offers.map((o, i) => this.offerCard(o, i, me))),
      this.build(me),
      h('div', { class: 'shop' }, h('button', { disabled: me.scrap < you.rerollCost, onclick: () => s.send({ t: 'reroll' }) }, `Reroll (${you.rerollCost})`)),
    );
  }

  /** What the stall offers. Rebuilt only when something on it changed. */
  private drawCounter(): void {
    const { s, station } = this;
    const m = s.match;
    const you = s.you;
    const me = m?.players.find((p) => p.slot === s.slot);
    const open = m && you && me?.inHub && you.picksLeft === 0 && station
      && !(station.kind === 'life' && m.mode === 'ffa');
    const key = open ? JSON.stringify([station.kind, me.scrap, you, m.duel, me.ready, m.phase]) : '';
    if (key === this.counterKey) return;
    this.counterKey = key;
    this.counter.hidden = !open;
    if (!open) return;
    const buy = (title: string, text: string, price: number, t: 'buyPart' | 'buyLife', sold = false) => fill(this.counter,
      h('div', { class: 'pair head' }, h('h2', {}, title), h('p', { class: 'scrap' }, `${me.scrap} scrap`)),
      h('p', {}, text),
      !sold && h('button', { class: 'go', disabled: me.scrap < price, onclick: () => s.send({ t }) }, `Buy for ${price}`));
    if (station.kind === 'parts') buy('Extra part', 'Choose one more part, right now.', PRICES.extraPart, 'buyPart');
    else if (station.kind === 'life') buy('Extra life', you.boughtLife ? 'Sold out. One each.' : 'One per match, so time it well.', PRICES.extraLife, 'buyLife', you.boughtLife);
    else if (station.kind === 'gate') fill(this.counter, h('p', { class: 'wait' }, m.phase === 'wave' ? 'Ready. Others are still fighting.' : 'Ready. Waiting for the others.'));
    else if (m.duel) this.duel();
    else fill(this.counter, h('p', { class: 'wait' }, m.mode === 'lives' ? 'Bets open when everyone is back.' : 'No duels with this few players.'));
  }

  private build(p: PublicPlayer): HTMLElement {
    const l = p.loadout;
    const s = computeStats(l);
    const parts = [
      `${WEAPONS[l.weapon].name} ${l.weaponLevel}`,
      ...l.modules.flatMap((m) => (m ? [`${MODULES[m.id].name} ${m.level}`] : [])),
    ];
    return h('p', { class: 'build' }, `${parts.join(', ')}. ${s.maxHp} health.`);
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
        h('strong', {}, p.name), this.build(p),
        canBet && h('div', { class: 'bets' }, h('small', {}, `Pays x${odds}`), ...stakes.map((n) =>
          h('button', {
            'aria-pressed': you.bet?.on === slot && you.bet.amount === n,
            onclick: () => s.send({ t: 'bet', on: slot, amount: n }),
          }, `Bet ${n}`))));
    };
    fill(this.counter,
      h('h2', {}, 'Next duel'),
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
    const title = m.phase === 'wave' ? (isBossWave(m.wave) ? `Boss wave ${m.wave}` : `Wave ${m.wave}`)
      : m.phase === 'workshop' ? (m.duel ? `Next: ${names(m.duel.a)} vs ${names(m.duel.b)}` : m.mode === 'ffa' && m.ffaNext ? 'Next: free-for-all' : `Next: ${isBossWave(m.wave + 1) ? 'BOSS wave' : 'wave'} ${m.wave + 1}`)
        : m.phase === 'ffa' ? `Free-for-all ${m.round}`
          : m.duel ? `${names(m.duel.a)} vs ${names(m.duel.b)}` : `Round ${m.round}`;
    const me = m.players.find((p) => p.slot === this.s.slot);
    const early = me?.inHub && m.phase === 'wave';
    fill(this.hud, h('b', {}, early ? 'The hub' : title), this.timer,
      m.phase === 'workshop' && isBossWave(m.wave + 1) && h('small', {}, `Boss next! Kill it in time${m.mode === 'ffa' ? ' for a bounty' : ' or lose a life'}`),
      early && h('small', {}, 'Others are still fighting'));
  }

  private fightText(): void {
    const { s } = this;
    const m = s.match!;
    const name = (slot: number) => (slot === s.slot ? 'You' : (m.players.find((p) => p.slot === slot)?.name ?? ''));
    if (m.phase !== 'results' || !m.result) return;
    const r = m.result;
    const lines: string[] = [];
    if (r.jackpot) lines.push('Jackpot! Every bet was against them.');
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
