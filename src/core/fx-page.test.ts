// fx.js in a page made of only what it touches (ARCHITECTURE.md §6): fake <audio>, Web Audio and
// storage, the events of «Звуки и движение», links and forms. Music switched off and on again at
// once must not give a second piece; the ordinary off still stops and lets go of the player; a
// short sound lets go of its Web Audio nodes when it ends, fails or is refused. The way to the
// next page (M10.2): a slide waits, a second press goes at once, presses of the browser's own are
// left alone, a form is never held and leaves the flag of its act, the door opens with it; the way
// out through the gate (M12.15) sends its POST at once by fetch and opens the sign-in only after
// GET /session says 401, or else sends the form the ordinary way; back
// from the back/forward cache the page is as before it left. The living courtyard (M10.3): the
// door of a place, the chains of the wind and the birds, the fountain. The cats and the gate of
// the founding (M10.4). Säckel (M10.5): the chest, the links beside it, the cat at the empty
// pouches, the coins after money written.

import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';

type Listener = (event: { type: string; target?: unknown; animationName?: string }) => void;

class FakeParam {
  value = 1;
  cancelScheduledValues() {}
  setValueAtTime(value: number) {
    this.value = value;
  }
  linearRampToValueAtTime(value: number) {
    this.value = value;
  }
}

class FakeNode {
  connected = true;
  connect<T>(next: T): T {
    return next;
  }
  disconnect() {
    this.connected = false;
  }
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeAudio {
  static made: FakeAudio[] = [];
  // Set by a test: play() is refused, as by the autoplay rules of a browser.
  static refuse = false;
  paused = true;
  loop = false;
  currentTime = 0;
  duration = 100;
  readyState = 1;
  volume = 1;
  listeners = new Map<string, Listener[]>();
  src: string;
  constructor(src: string) {
    this.src = src;
    FakeAudio.made.push(this);
  }
  play(): Promise<void> {
    if (FakeAudio.refuse) return Promise.reject(new Error('NotAllowedError'));
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  load() {}
  removeAttribute(name: string) {
    if (name === 'src') this.src = '';
  }
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  fire(type: string) {
    for (const listener of this.listeners.get(type) ?? []) listener({ type });
  }
}

// One AudioContext of the page; every <audio> it plays through, with its source and gain node.
class FakeContext {
  static last: FakeContext | null = null;
  state = 'running';
  currentTime = 0;
  destination = new FakeNode();
  wires: { audio: FakeAudio; source: FakeNode; gain: FakeGain }[] = [];
  private nextGain: FakeGain | null = null;
  constructor() {
    FakeContext.last = this;
  }
  createGain() {
    this.nextGain = new FakeGain();
    return this.nextGain;
  }
  createMediaElementSource(audio: FakeAudio) {
    const source = new FakeNode();
    this.wires.push({ audio, source, gain: this.nextGain! });
    return source;
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }
}

class FakeClassList {
  names = new Set<string>();
  add(...names: string[]) {
    for (const name of names) this.names.add(name);
  }
  remove(...names: string[]) {
    for (const name of names) this.names.delete(name);
  }
  toggle(name: string, on?: boolean) {
    if (on ?? !this.names.has(name)) this.names.add(name);
    else this.names.delete(name);
    return this.names.has(name);
  }
  contains(name: string) {
    return this.names.has(name);
  }
}

class FakeElement {
  classList = new FakeClassList();
  dataset: Record<string, string> = {};
}

// <a href> as fx.js reads it: its address in parts, data-fx and data-keep, target and download.
class FakeLink extends FakeElement {
  href: string;
  origin: string;
  pathname: string;
  search: string;
  target = '';
  attributes = new Set<string>();
  constructor(href: string, fx?: string, keep = false) {
    super();
    const url = new URL(href, ORIGIN);
    this.href = url.href;
    this.origin = url.origin;
    this.pathname = url.pathname;
    this.search = url.search;
    if (fx !== undefined) this.dataset.fx = fx;
    if (keep) this.dataset.keep = '';
  }
  closest() {
    return this;
  }
  hasAttribute(name: string) {
    return this.attributes.has(name);
  }
}

// <form method="post"> with the frames of a door in its button. requestSubmit() fires the submit
// event of the page as the browser does, with the button; `ordinary` — whether each such sending
// went (no listener held it), so the browser sent the form itself.
let submitted:
  ((form: FakeForm, submitter: FakeElement | null) => { defaultPrevented: boolean }) | null = null;
class FakeForm extends FakeElement {
  method = 'post';
  action: string;
  frames = new FakeElement();
  ordinary: boolean[] = [];
  // The button of each requestSubmit().
  by: (FakeElement | null)[] = [];
  constructor(action: string, fx?: string, door?: string) {
    super();
    this.action = new URL(action, ORIGIN).href;
    if (fx !== undefined) this.dataset.fx = fx;
    if (door !== undefined) this.dataset.door = door;
  }
  querySelector(selector: string) {
    return selector === '.frames' ? this.frames : null;
  }
  requestSubmit(submitter: FakeElement | null = null) {
    this.by.push(submitter);
    this.ordinary.push(!submitted!(this, submitter).defaultPrevented);
  }
}

class FakeInput {
  checked = false;
  value = '';
  parentElement = null;
  dataset: { setting: string };
  type: 'checkbox' | 'range';
  constructor(setting: string, type: 'checkbox' | 'range') {
    this.dataset = { setting };
    this.type = type;
  }
}

const ORIGIN = 'https://hof.test';

// A box of the courtyard as fx.js measures it, in px of the window.
type Box = { left: number; top: number; right: number; bottom: number };
class FakeBox extends FakeElement {
  box: Box;
  // What closest() finds, by the selector.
  outer: Record<string, FakeBox> = {};
  style = {
    transformOrigin: '',
    removeProperty(name: string) {
      if (name === 'transform-origin') this.transformOrigin = '';
    },
  };
  offsetWidth = 0;
  constructor(box: Box, ...names: string[]) {
    super();
    this.box = box;
    this.classList.add(...names);
  }
  getBoundingClientRect() {
    const { left, top, right, bottom } = this.box;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }
  getClientRects() {
    return this.box.right > this.box.left ? [this.getBoundingClientRect()] : [];
  }
  closest(selector: string) {
    return this.outer[selector] ?? null;
  }
  addEventListener() {}
}

// The courtyard of a computer 1440×900: the map right of the banner (1152 px wide, its top 34 px
// cut off), the layers, and the door of the treasury twice — in its link and on the map of the
// phone, not drawn here. `door` moves the drawn door.
function courtyard(door: Box = { left: 722.25, top: 287.75, right: 776.25, bottom: 396.5 }) {
  const map = new FakeBox({ left: 288, top: 0, right: 1440, bottom: 610 }, 'court-map');
  const inner = new FakeBox({ left: 288, top: -34, right: 1440, bottom: 734 }, 'court-inner');
  const doors = [
    new FakeBox(door, 'door', 'door-treasury'),
    new FakeBox({ left: 0, top: 0, right: 0, bottom: 0 }, 'door', 'door-treasury'),
  ];
  // M12.15: the opening of the gate (175–245 × 440–560 of the map), on the map of the computer and
  // of the phone.
  const gates = [
    new FakeBox({ left: 419.25, top: 296, right: 471.75, bottom: 386 }, 'door', 'door-gate'),
    new FakeBox({ left: 0, top: 0, right: 0, bottom: 0 }, 'door', 'door-gate'),
  ];
  for (const d of [...doors, ...gates]) d.outer = { '.court-inner': inner, '.court-map': map };
  const leaves = ['olive', 'bush-l', 'bush-r', 'tree'].map(
    (name) => new FakeBox(map.box, 'fx', 'fx-leaves', `fx-${name}`),
  );
  const banners = ['gate-l', 'gate-r', 'tower'].map(
    (name) => new FakeBox(map.box, 'fx', 'fx-banner', `fx-${name}`),
  );
  return {
    map,
    inner,
    doors,
    gates,
    leaves,
    banners,
    fountain: new FakeBox(map.box, 'fx', 'fx-fountain'),
    flock: new FakeBox(map.box, 'fx', 'fx-birds'),
  };
}
type Court = ReturnType<typeof courtyard>;

// A thing with data-poke (a cat), or a control inside one: what closest() finds from it out.
class FakeThing extends FakeElement {
  style = {
    values: new Map<string, string>(),
    setProperty(name: string, value: string) {
      this.values.set(name, value);
    },
  };
  offsetWidth = 0;
  control: boolean;
  // M13.7: a cat hears the end of its pose.
  listeners = new Map<string, Listener[]>();
  constructor(poke: string | null, control = false) {
    super();
    if (poke !== null) this.dataset.poke = poke;
    this.control = control;
  }
  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  removeEventListener(type: string, listener: Listener) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((one) => one !== listener),
    );
  }
  // An animation of the thing over: its listeners hear it, and so do those of the page.
  fire(type: string, animationName: string) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ type, animationName, target: this });
    }
  }
  closest(selector: string) {
    if (selector.includes('[data-poke]') && this.dataset.poke !== undefined) return this;
    if (selector.includes('button') && this.control) return this;
    return null;
  }
  getClientRects() {
    return [{}];
  }
}

function memory() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

type Settings = Partial<Record<'anim' | 'sound' | 'music', boolean>>;

// A new page each time: its own storage, block and module instance of fx.js. `settings` are kept
// on this device before the page opens; `phone` — the window is as narrow as a phone; `arrived` —
// what fx-head.js left on <html>; `court` — the page is the courtyard; `reduced` — the system asks
// for less motion; `active` — whether the person has acted on the page yet (unknown if left out);
// `local` — the storage of this device, kept from an earlier page; `fetching` — the browser has
// fetch (M12.15: an old one has not). M13.8: `settings: null` keeps nothing before the page opens
// (a new device, or `local` as an earlier page left it); `blocked` — the page cannot reach
// localStorage at all.
let pages = 0;
async function openChambers({
  settings = {},
  phone = false,
  arrived,
  court,
  reduced = false,
  active,
  local = memory(),
  elements = {},
  fetching = true,
  blocked = false,
  drive,
}: {
  settings?: Settings | null;
  phone?: boolean;
  arrived?: string;
  court?: Court;
  reduced?: boolean;
  active?: boolean;
  local?: ReturnType<typeof memory>;
  // Elements of the page by selector: the gate of the founding, the banner, the cats.
  elements?: Record<string, FakeElement>;
  fetching?: boolean;
  blocked?: boolean;
  // Prototype A of M14: the document has Turbo and drive.js, which opens every address in it and
  // keeps the waits fx.js asks for; with `sends`, Turbo sends every form too (M14.3).
  drive?: { holds: number[]; sends?: boolean };
} = {}) {
  FakeAudio.made = [];
  FakeAudio.refuse = false;
  FakeContext.last = null;
  const inputs = {
    anim: new FakeInput('anim', 'checkbox'),
    sound: new FakeInput('sound', 'checkbox'),
    soundVol: new FakeInput('soundVol', 'range'),
    music: new FakeInput('music', 'checkbox'),
    musicVol: new FakeInput('musicVol', 'range'),
  };
  const blockListeners = new Map<string, Listener[]>();
  const block = {
    hidden: true,
    querySelectorAll: () => Object.values(inputs),
    addEventListener(type: string, listener: Listener) {
      blockListeners.set(type, [...(blockListeners.get(type) ?? []), listener]);
    },
  };
  const session = memory();
  if (settings !== null) local.setItem('hof.fx', JSON.stringify(settings));
  const root = new FakeElement();
  if (arrived !== undefined) root.dataset.arrived = arrived;
  const forms: FakeForm[] = [];
  const assigned: string[] = [];
  const replaced: string[] = [];
  // The requests of fetch (M11.6, M12.15), each waiting until the test answers it: a status (0 is
  // the redirect fetch cannot read) or an error of the network.
  const net: {
    url: string;
    options?: Record<string, unknown>;
    answer: (a: number | Error) => void;
  }[] = [];
  const fakeFetch = (url: string, options?: Record<string, unknown>) =>
    new Promise((resolve, reject) =>
      net.push({
        url: String(url),
        options,
        answer: (a) =>
          a instanceof Error
            ? reject(a)
            : resolve({ status: a, type: a === 0 ? 'opaqueredirect' : 'basic' }),
      }),
    );
  // The listeners of the document and of the window, by the type of event.
  const on = { document: new Map<string, Listener[]>(), window: new Map<string, Listener[]>() };
  const listen = (where: Map<string, Listener[]>) => (type: string, listener: Listener) =>
    void where.set(type, [...(where.get(type) ?? []), listener]);
  // The view now shown: a view Turbo puts in place may be another one (render()).
  let view = court;
  const doc = {
    hidden: false,
    readyState: 'loading',
    documentElement: root,
    getElementById: (id: string) => (id === 'fx-settings' ? (view ? null : block) : null),
    addEventListener: listen(on.document),
    querySelector: (selector: string) =>
      elements[selector] ??
      { '.fx-fountain': view?.fountain, '.fx-birds': view?.flock }[selector] ??
      null,
    querySelectorAll: (selector: string): unknown[] => {
      if (selector === '.fx-leaves') return view?.leaves ?? [];
      if (selector === '.fx-fountain, .fx-banner, .door') {
        return view ? [view.fountain, ...view.banners, ...view.doors] : [];
      }
      if (selector === '.court-inner') return view ? [view.inner] : [];
      const all = Object.values(elements);
      if (selector === '.cat.meow') return all.filter((e) => e.classList.contains('meow'));
      if (selector === '.sniffing') return all.filter((e) => e.classList.contains('sniffing'));
      if (selector !== '.frames.open, .door.open, .gate-open.open, [data-poke="chest"].open') {
        return [];
      }
      return [
        ...forms.map((form) => form.frames),
        ...(view?.doors ?? []),
        ...(view?.gates ?? []),
        ...all,
      ].filter((element) => element.classList.contains('open'));
    },
    getElementsByClassName: (name: string) =>
      [...(view?.doors ?? []), ...(view?.gates ?? [])].filter((door) =>
        door.classList.contains(name),
      ),
  };
  const activation = active === undefined ? undefined : { hasBeenActive: active };
  // The system setting «reduce motion», which the page can see change.
  const motion = { reduced };
  const media: Listener[] = [];
  Object.defineProperty(globalThis, 'navigator', {
    value: { userActivation: activation },
    configurable: true,
    writable: true,
  });
  Object.assign(globalThis, {
    window: {
      hofDrive:
        drive === undefined
          ? undefined
          : {
              drives: () => true,
              sends: () => drive.sends === true,
              hold: (ms: number) => void drive.holds.push(ms),
            },
      get localStorage() {
        if (blocked) throw new Error('SecurityError');
        return local;
      },
      sessionStorage: session,
    },
    document: doc,
    innerWidth: 1440,
    innerHeight: 900,
    // The frames of a layer: named by its last class, fx-olive, fx-gate-l, door-treasury.
    getComputedStyle: (element: FakeBox) => ({
      backgroundImage: element.classList.contains('wake')
        ? `url("${ORIGIN}/static/img/${[...element.classList.names].findLast((n) => /^(fx|door)-/.test(n))}.webp")`
        : 'none',
    }),
    Image: class {
      src = '';
      constructor() {
        images.made += 1;
      }
      decode() {
        images.asked.push(this.src.replace(`${ORIGIN}/static/img/`, ''));
        return images.hold
          ? new Promise<void>((done) => images.held.push(done))
          : Promise.resolve();
      }
    },
    location: {
      assign: (address: string) => void assigned.push(address),
      replace: (address: string) => void replaced.push(address),
      pathname: '/',
      search: '',
    },
    fetch: fetching ? fakeFetch : undefined,
    matchMedia: (query: string) => ({
      get matches() {
        return query.includes('max-width') ? phone : query.includes('reduce') && motion.reduced;
      },
      addEventListener: (type: string, listener: Listener) => void media.push(listener),
    }),
    addEventListener: listen(on.window),
    Audio: FakeAudio,
    AudioContext: FakeContext,
    Element: FakeElement,
    HTMLAnchorElement: FakeLink,
    HTMLElement: FakeBox,
    HTMLInputElement: FakeInput,
    HTMLFormElement: FakeForm,
    HTMLMediaElement: { HAVE_METADATA: 1 },
  });
  pages += 1;
  await import(`./static/fx.js?page=${pages}`);
  const fire = <E extends { type: string }>(where: Map<string, Listener[]>, event: E): E => {
    for (const listener of where.get(event.type) ?? []) listener(event);
    return event;
  };
  // A press on a link as a browser sends it: the main button and no key, unless said otherwise.
  const press = (link: FakeLink, keys: Partial<Record<string, number | boolean>> = {}) =>
    fire(on.document, {
      type: 'click',
      target: link,
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      ...keys,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    });
  const send = (form: FakeForm, submitter: FakeElement | null = null) => {
    if (!forms.includes(form)) forms.push(form);
    return fire(on.document, {
      type: 'submit',
      target: form,
      submitter,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    });
  };
  submitted = send;
  const flag = (key: string) =>
    JSON.parse(session.getItem(key) ?? 'null') as Record<string, unknown> | null;
  const backFromCache = () => fire(on.window, { type: 'pageshow', persisted: true });
  const hide = () => fire(on.window, { type: 'pagehide', persisted: true });
  // A box changes by «change», a slider by «input» and, when let go, «change».
  const change = async (input: FakeInput, value: boolean | string) => {
    if (typeof value === 'boolean') input.checked = value;
    else input.value = value;
    const types = input.type === 'checkbox' ? ['change'] : ['input', 'change'];
    for (const type of types) {
      for (const listener of blockListeners.get(type) ?? []) listener({ type, target: input });
    }
    await settle();
  };
  // The tab hidden or seen again; the page loaded; an action of the person.
  const seen = (on_: boolean) => {
    doc.hidden = !on_;
    fire(on.document, { type: 'visibilitychange' });
  };
  const loaded = () => fire(on.window, { type: 'load' });
  const act = () => {
    if (activation) activation.hasBeenActive = true;
    fire(on.window, { type: 'pointerdown' });
  };
  // A press of a pointer on a thing (a cat), as a click.
  const poke = (thing: FakeThing) =>
    fire(on.document, {
      type: 'click',
      target: thing,
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    });
  const reduce = (on_: boolean) => {
    motion.reduced = on_;
    for (const listener of media) listener({ type: 'change' });
  };
  // Turbo (drive.js): another view put in place — with a courtyard of its own or none — and a
  // visit of Back or Forward.
  const render = (next?: Court) => {
    view = next;
    fire(on.document, { type: 'turbo:render' });
  };
  const restore = () => fire(on.document, { type: 'turbo:visit', detail: { action: 'restore' } });
  return {
    inputs,
    change,
    root,
    press,
    send,
    flag,
    assigned,
    backFromCache,
    hide,
    seen,
    loaded,
    act,
    reduce,
    poke,
    local,
    net,
    replaced,
    render,
    restore,
  };
}

// The frames of the courtyard asked for by fx.js (new Image()), counted over every page, and the
// files in the order asked. While `hold` is on, a decode waits in `held` until the test lets it go.
const images = { made: 0, asked: [] as string[], hold: false, held: [] as (() => void)[] };

// Lets the promises of play() and resume() run.
async function settle() {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

const pieces = () => FakeAudio.made.filter((audio) => audio.src.includes('/music/'));
const playing = () => pieces().filter((audio) => !audio.paused);
const wiresOf = (audio: FakeAudio) => FakeContext.last!.wires.find((wire) => wire.audio === audio)!;

describe('fx.js in a page: music', () => {
  test('off and on at once: the same player comes back, never a second piece', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { inputs, change } = await openChambers();
    await change(inputs.music, true);
    assert.equal(pieces().length, 1);
    assert.equal(playing().length, 1);
    const [first] = pieces();

    await change(inputs.music, false);
    // Fading out: still heard.
    assert.equal(playing().length, 1);
    await change(inputs.music, true);
    assert.equal(pieces().length, 1, 'no second player');
    assert.deepEqual(playing(), [first]);
    assert.ok(wiresOf(first!).gain.gain.value > 0, 'faded in again');

    // The stop of the fade-out does not come later and silence the piece.
    t.mock.timers.tick(1000);
    await settle();
    assert.deepEqual(playing(), [first]);
    assert.ok(first!.src.includes('/music/'));
    assert.equal(wiresOf(first!).source.connected, true);
  });

  test('the ordinary off: faded out, stopped, its nodes let go; on again — one new piece', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { inputs, change } = await openChambers();
    await change(inputs.music, true);
    const [first] = pieces();
    await change(inputs.music, false);
    assert.equal(wiresOf(first!).gain.gain.value, 0);
    t.mock.timers.tick(450);
    await settle();
    assert.equal(first!.paused, true);
    assert.equal(first!.src, '');
    assert.equal(wiresOf(first!).source.connected, false);
    assert.equal(wiresOf(first!).gain.connected, false);

    await change(inputs.music, true);
    assert.equal(FakeAudio.made.length, 2, 'one new player');
    assert.equal(playing().length, 1);
    assert.notEqual(playing()[0], first);
  });
});

describe('fx.js in a page: a short sound lets go of its nodes', () => {
  for (const end of ['ended', 'error'] as const) {
    test(`after «${end}»`, async () => {
      const { inputs, change } = await openChambers();
      await change(inputs.sound, true);
      await change(inputs.soundVol, '70');
      const [coins] = FakeAudio.made;
      assert.match(coins!.src, /^\/static\/sounds\/coins-[12]\.m4a$/);
      assert.equal(wiresOf(coins!).source.connected, true);
      coins!.fire(end);
      assert.equal(wiresOf(coins!).source.connected, false);
      assert.equal(wiresOf(coins!).gain.connected, false);
    });
  }

  test('when the browser refuses to play it', async () => {
    const { inputs, change } = await openChambers();
    await change(inputs.sound, true);
    FakeAudio.refuse = true;
    await change(inputs.soundVol, '70');
    const [coins] = FakeAudio.made;
    assert.equal(wiresOf(coins!).source.connected, false);
    assert.equal(wiresOf(coins!).gain.connected, false);
  });
});

const sounds = (name: string) =>
  FakeAudio.made.filter((audio) => audio.src.startsWith(`/static/sounds/${name}-`));

describe('fx.js in a page: the way to the next page by a link', () => {
  test('a slide: the class at once, the flag, the link followed after 0,5 s', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const { press, root, flag, assigned } = await openChambers({ settings: { anim: true } });
    const users = new FakeLink('/admin/users', 'left', true);
    assert.equal(press(users).defaultPrevented, true);
    assert.deepEqual([...root.classList.names].sort(), ['fx-on', 'go-left', 'keep-banner']);
    assert.deepEqual(flag('hof.arrive'), {
      fx: 'left',
      to: `${ORIGIN}/admin/users`,
      at: 1_000_000,
      keep: true,
    });
    t.mock.timers.tick(499);
    assert.deepEqual(assigned, []);
    t.mock.timers.tick(1);
    assert.deepEqual(assigned, [`${ORIGIN}/admin/users`]);
  });

  test('a second press while it slides: the browser follows that link at once', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { press, flag, assigned } = await openChambers({ settings: { anim: true } });
    press(new FakeLink('/account', 'left', true));
    const again = press(new FakeLink('/', 'right', true));
    assert.equal(again.defaultPrevented, false, 'not held');
    assert.equal(flag('hof.arrive')?.to, `${ORIGIN}/`);
    t.mock.timers.tick(1000);
    assert.deepEqual(assigned, [], 'the first link is not followed after it');

    // The same link pressed again goes at once as well.
    const { press: press2, assigned: assigned2 } = await openChambers({ settings: { anim: true } });
    const link = new FakeLink('/account', 'left', true);
    press2(link);
    assert.equal(press2(link).defaultPrevented, false);
    t.mock.timers.tick(1000);
    assert.deepEqual(assigned2, []);
  });

  test('presses of the browser’s own: no effect, no flag, nothing held', async () => {
    const cases: [string, Partial<Record<string, number | boolean>>, (link: FakeLink) => void][] = [
      ['⌘', { metaKey: true }, () => {}],
      ['Ctrl', { ctrlKey: true }, () => {}],
      ['Shift', { shiftKey: true }, () => {}],
      ['Alt', { altKey: true }, () => {}],
      ['the middle button', { button: 1 }, () => {}],
      ['target', {}, (link) => void (link.target = '_blank')],
      ['download', {}, (link) => void link.attributes.add('download')],
    ];
    for (const [name, keys, mark] of cases) {
      const { press, root, flag } = await openChambers({ settings: { anim: true, sound: true } });
      const link = new FakeLink('/admin/users', 'left', true);
      mark(link);
      assert.equal(press(link, keys).defaultPrevented, false, name);
      assert.deepEqual([...root.classList.names], ['fx-on'], name);
      assert.equal(flag('hof.arrive'), null, name);
    }
  });

  test('without «Анимации» nothing waits; with «Звуки» a page turned still rustles on the next page', async () => {
    const off = await openChambers();
    assert.equal(off.press(new FakeLink('/admin/users', 'left', true)).defaultPrevented, false);
    assert.equal(off.press(new FakeLink('/saeckel/history', 'flip-fwd')).defaultPrevented, false);
    assert.equal(off.flag('hof.arrive'), null);
    assert.deepEqual([...off.root.classList.names], []);

    const sound = await openChambers({ settings: { sound: true } });
    assert.equal(sound.press(new FakeLink('/admin/users', 'left', true)).defaultPrevented, false);
    assert.equal(sound.flag('hof.arrive'), null, 'a slide has no sound');
    assert.equal(sound.press(new FakeLink('/saeckel/history', 'flip-fwd')).defaultPrevented, false);
    assert.equal(sound.flag('hof.arrive')?.fx, 'flip-fwd');
    assert.deepEqual([...sound.root.classList.names], []);
  });

  test('put away while it slides (Back at once): the link is not followed, the flag is gone', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { press, hide, flag, assigned } = await openChambers({ settings: { anim: true } });
    press(new FakeLink('/admin/users', 'left', true));
    hide();
    assert.equal(flag('hof.arrive'), null);
    t.mock.timers.tick(1000);
    assert.deepEqual(assigned, []);

    // The page that goes by its own slide keeps the flag for the next page.
    const done = await openChambers({ settings: { anim: true } });
    done.press(new FakeLink('/admin/users', 'left', true));
    t.mock.timers.tick(500);
    done.hide();
    assert.equal(done.flag('hof.arrive')?.fx, 'left');
  });

  test('a page of the book turned: a slide the same way', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { press, root, flag, assigned } = await openChambers({ settings: { anim: true } });
    assert.equal(press(new FakeLink('/saeckel/', 'flip-back')).defaultPrevented, true);
    assert.ok(root.classList.contains('go-right'));
    assert.ok(!root.classList.contains('keep-banner'));
    assert.equal(flag('hof.arrive')?.fx, 'flip-back');
    t.mock.timers.tick(500);
    assert.deepEqual(assigned, [`${ORIGIN}/saeckel/`]);
  });

  test('flip-fwd-phone: turned on the phone, an ordinary link on a computer', async () => {
    const computer = await openChambers({ settings: { anim: true, sound: true } });
    const pouch = new FakeLink('/saeckel/pouches/3', 'flip-fwd-phone');
    assert.equal(computer.press(pouch).defaultPrevented, false);
    assert.equal(computer.flag('hof.arrive'), null);
    assert.deepEqual([...computer.root.classList.names], ['fx-on']);

    const phone = await openChambers({ settings: { anim: true }, phone: true });
    assert.equal(phone.press(pouch).defaultPrevented, true);
    assert.equal(phone.flag('hof.arrive')?.fx, 'flip-fwd');
    assert.ok(phone.root.classList.contains('go-left'));
  });

  test('«Назад» and «Следующие 50»: only the flag of the sound, never held', async () => {
    const { press, root, flag } = await openChambers({ settings: { anim: true, sound: true } });
    assert.equal(press(new FakeLink('/saeckel/history?page=2', 'page')).defaultPrevented, false);
    assert.deepEqual(flag('hof.arrive'), {
      fx: 'page',
      to: `${ORIGIN}/saeckel/history?page=2`,
      at: flag('hof.arrive')?.at,
      keep: false,
    });
    assert.deepEqual([...root.classList.names], ['fx-on']);
  });

  test('a link without data-fx, or with an unknown one, is ordinary', async () => {
    const { press, flag } = await openChambers({ settings: { anim: true, sound: true } });
    assert.equal(press(new FakeLink('/saeckel/pouches/new')).defaultPrevented, false);
    assert.equal(press(new FakeLink('/x', 'spin')).defaultPrevented, false);
    assert.equal(flag('hof.arrive'), null);
  });
});

describe('fx.js in a page: a form', () => {
  test('«Покинуть двор» not taken over (a browser without fetch) goes at once: the flag of its act, the door opens, then creaks', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 2_000_000 });
    const { send, flag, net } = await openChambers({
      settings: { anim: true, sound: true },
      fetching: false,
    });
    const logout = new FakeForm('/logout', 'logout', 'gate');
    assert.equal(send(logout).defaultPrevented, false, 'never held');
    assert.deepEqual(flag('hof.after'), { act: 'logout', action: '/logout', at: 2_000_000 });
    assert.ok(logout.frames.classList.contains('open'));
    // The creak is not made while the form is being sent: after it, in the next task.
    assert.equal(sounds('door').length, 0);
    t.mock.timers.tick(0);
    assert.equal(sounds('door').length, 1);

    // Sent again in the same page: held by the guard, the flag stays the first one's.
    assert.equal(send(logout).defaultPrevented, true);
    t.mock.timers.tick(0);
    assert.equal(sounds('door').length, 1);

    // Any other form takes the flag away.
    assert.equal(send(new FakeForm('/account/password')).defaultPrevented, false);
    assert.equal(flag('hof.after'), null);
    assert.equal(net.length, 0);
  });

  test('without «Анимации» the door stays closed; with «Звуки» it creaks; with neither no flag', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const sound = await openChambers({ settings: { sound: true } });
    const logout = new FakeForm('/logout', 'logout');
    sound.send(logout);
    t.mock.timers.tick(0);
    assert.ok(!logout.frames.classList.contains('open'));
    assert.equal(sounds('door').length, 1);

    const none = await openChambers();
    const quiet = new FakeForm('/logout', 'logout');
    assert.equal(none.send(quiet).defaultPrevented, false);
    t.mock.timers.tick(0);
    assert.equal(none.flag('hof.after'), null);
    assert.ok(!quiet.frames.classList.contains('open'));
    assert.equal(sounds('door').length, 0);
  });

  test('a form sent while the page slides away: the link is not followed after it', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { press, send, assigned } = await openChambers({ settings: { anim: true } });
    press(new FakeLink('/account', 'left', true));
    assert.equal(send(new FakeForm('/account/password')).defaultPrevented, false);
    t.mock.timers.tick(1000);
    assert.deepEqual(assigned, []);
  });
});

describe('fx.js in a page: the way out through the gate (M12.15)', () => {
  const out = () => new FakeForm('/logout', 'logout', 'gate');
  // The requests of fetch so far, as "METHOD path".
  const asked = (net: { url: string; options?: Record<string, unknown> }[]) =>
    net.map(
      ({ url, options }) =>
        `${typeof options?.method === 'string' ? options.method : 'GET'} ${new URL(url, ORIGIN).pathname}`,
    );

  test('the POST at once by fetch, the zoom into the gate; the sign-in only after the 401 of /session and the animation', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 4_000_000 });
    const court = courtyard();
    const { send, root, flag, assigned, net } = await openChambers({
      settings: { anim: true, sound: true },
      court,
    });
    const logout = out();
    assert.equal(send(logout, new FakeElement()).defaultPrevented, true, 'taken over');
    assert.deepEqual(asked(net), ['POST /logout']);
    const { body, ...options } = net[0]!.options!;
    assert.deepEqual(options, {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'manual',
      keepalive: true,
    });
    assert.equal(String(body), '', 'as empty as the body of the form');
    assert.ok(root.classList.contains('go-door'));
    assert.ok(logout.frames.classList.contains('open'), 'the door of the button opens');
    assert.deepEqual(
      court.gates.map((gate) => gate.classList.contains('open')),
      [true, false],
      'the gate drawn, not the one of the phone',
    );
    // The middle of the opening of the gate in per cent of the map: 210 and 500 of 1536×1024.
    const [x, y] = court.inner.style.transformOrigin.split(' ').map((v) => parseFloat(v));
    assert.ok(Math.abs(x! - (210 / 1536) * 100) < 0.01, String(x));
    assert.ok(Math.abs(y! - (500 / 1024) * 100) < 0.01, String(y));
    assert.equal(flag('hof.after'), null);
    t.mock.timers.tick(0);
    assert.equal(sounds('door').length, 1);
    // The answer of the POST is a redirect fetch cannot read: it proves nothing, /session is asked.
    net[0]!.answer(0);
    await settle();
    assert.deepEqual(asked(net), ['POST /logout', 'GET /session']);
    assert.deepEqual(net[1]!.options, { cache: 'no-store' });
    net[1]!.answer(401);
    await settle();
    t.mock.timers.tick(1699);
    assert.deepEqual(assigned, [], 'the animation first');
    t.mock.timers.tick(1);
    assert.deepEqual(assigned, [`${ORIGIN}/login`]);
    assert.deepEqual(flag('hof.arrive'), {
      fx: 'door',
      to: `${ORIGIN}/login`,
      at: 4_001_700,
      keep: false,
    });
    t.mock.timers.tick(5000);
    assert.deepEqual(assigned, [`${ORIGIN}/login`], 'once');
    assert.deepEqual(logout.ordinary, [], 'the form is not sent');
  });

  test('the animation over first: the sign-in when the 401 comes; where the gate is not seen, the dark of 0,5 s', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { send, root, assigned, net } = await openChambers({ settings: { anim: true } });
    send(out());
    assert.ok(root.classList.contains('go-dark'));
    t.mock.timers.tick(2000);
    assert.deepEqual(assigned, []);
    net[0]!.answer(new Error('the answer lost'));
    await settle();
    net[1]!.answer(401);
    await settle();
    assert.deepEqual(assigned, [`${ORIGIN}/login`], 'the POST got there: no session is enough');
  });

  test('no proof, no way out: a session still there, a refusal, no network — the same form the ordinary way, once', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const cases: [string, number | Error, number | Error][] = [
      ['a session still there', 0, 204],
      ['refused (403), the session still there', 403, 204],
      ['an error of the server (500)', 500, 204],
      ['an answer of /session that is not 401', 0, 502],
      ['no network', new Error('offline'), new Error('offline')],
    ];
    for (const [name, post, session] of cases) {
      const { send, flag, assigned, net } = await openChambers({ settings: { anim: true } });
      const logout = out();
      const button = new FakeElement();
      send(logout, button);
      net[0]!.answer(post);
      await settle();
      net[1]!.answer(session);
      await settle();
      assert.deepEqual(logout.ordinary, [true], `${name}: sent by the browser, past the guard`);
      assert.deepEqual(logout.by, [button], `${name}: with its button`);
      assert.equal(flag('hof.after')?.act, 'logout', name);
      t.mock.timers.tick(5000);
      assert.deepEqual(assigned, [], `${name}: no sign-in of its own`);
      assert.deepEqual(logout.ordinary, [true], `${name}: once`);
      assert.equal(send(logout).defaultPrevented, true, `${name}: then the guard holds it`);
    }
  });

  test('nothing known within 3 s: the ordinary sending; an answer after it opens nothing', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { send, assigned, net } = await openChambers({
      settings: { anim: true },
      court: courtyard(),
    });
    const logout = out();
    send(logout);
    t.mock.timers.tick(2999);
    assert.deepEqual(logout.ordinary, []);
    t.mock.timers.tick(1);
    assert.deepEqual(logout.ordinary, [true]);
    net[0]!.answer(0);
    await settle();
    net[1]?.answer(401);
    await settle();
    assert.deepEqual(assigned, [], 'one way only');
  });

  test('a second press waits for the same end; no other form or link goes meanwhile', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { send, press, flag, net, assigned } = await openChambers({ settings: { anim: true } });
    const logout = out();
    send(logout);
    assert.equal(send(logout).defaultPrevented, true, 'pressed again');
    assert.equal(send(out()).defaultPrevented, true, 'the other form of the way out');
    assert.equal(send(new FakeForm('/account/password')).defaultPrevented, true, 'another form');
    assert.equal(press(new FakeLink('/account', 'left', true)).defaultPrevented, true, 'a link');
    assert.equal(flag('hof.arrive'), null);
    const tab = new FakeLink('/account', 'left');
    assert.equal(
      press(tab, { ctrlKey: true }).defaultPrevented,
      false,
      'a new tab is the browser’s',
    );
    assert.deepEqual(asked(net), ['POST /logout'], 'one POST');
    net[0]!.answer(0);
    await settle();
    net[1]!.answer(401);
    await settle();
    t.mock.timers.tick(500);
    assert.deepEqual(assigned, [`${ORIGIN}/login`]);
    assert.equal(send(logout).defaultPrevented, true, 'on its way to the sign-in');
    assert.deepEqual(logout.ordinary, []);
  });

  test('without «Анимации», with less motion, without fetch: the form goes at once, nothing fetched', async () => {
    for (const page of [
      { settings: { sound: true } },
      { settings: { anim: true }, reduced: true },
      { settings: { anim: true }, fetching: false },
    ]) {
      const { send, net, root } = await openChambers(page);
      assert.equal(send(out()).defaultPrevented, false, JSON.stringify(page));
      assert.equal(net.length, 0, JSON.stringify(page));
      assert.ok(!root.classList.contains('go-dark'), JSON.stringify(page));
    }
  });

  test('put away on its way out (Back, a closed tab): nothing opens; back from the cache as before', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const court = courtyard();
    const { send, root, assigned, net, hide, backFromCache } = await openChambers({
      settings: { anim: true },
      court,
    });
    const logout = out();
    send(logout);
    hide();
    net[0]!.answer(0);
    await settle();
    net[1]!.answer(401);
    await settle();
    t.mock.timers.tick(5000);
    assert.deepEqual(assigned, []);
    assert.deepEqual(logout.ordinary, []);
    backFromCache();
    assert.deepEqual([...root.classList.names], ['fx-on']);
    assert.ok(!logout.frames.classList.contains('open'));
    assert.ok(court.gates.every((gate) => !gate.classList.contains('open')));
    assert.equal(court.inner.style.transformOrigin, '');
    assert.equal(send(logout).defaultPrevented, true, 'a new way out');
    assert.deepEqual(asked(net), ['POST /logout', 'GET /session', 'POST /logout']);
  });

  test('the watch of the session (M11.6) leads nowhere while the page goes out', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { send, net, replaced } = await openChambers({
      settings: { anim: true },
      elements: { '[data-session]': new FakeElement() },
    });
    t.mock.timers.tick(59_000);
    send(out());
    t.mock.timers.tick(1000);
    assert.deepEqual(asked(net), ['POST /logout', 'GET /session'], 'the minute of the watch');
    net[1]!.answer(401);
    await settle();
    assert.deepEqual(replaced, []);
  });
});

describe('fx.js in a page: back from the back/forward cache and the arrival', () => {
  test('as before it left: light, the door closed, the slide not followed; a form goes again', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { press, send, root, assigned, backFromCache } = await openChambers({
      settings: { anim: true },
      fetching: false,
    });
    const logout = new FakeForm('/logout', 'logout');
    send(logout);
    press(new FakeLink('/admin/users', 'left', true));
    backFromCache();
    assert.deepEqual([...root.classList.names], ['fx-on']);
    assert.ok(!logout.frames.classList.contains('open'));
    t.mock.timers.tick(1000);
    assert.deepEqual(assigned, []);
    assert.equal(send(logout).defaultPrevented, false, 'the guard is reset');
  });

  test('a page turned or rustled: the sound of a page once; data-arrived is taken', async () => {
    for (const arrived of ['flip-fwd', 'flip-back', 'page']) {
      const { root } = await openChambers({ settings: { sound: true }, arrived });
      assert.equal(sounds('page').length, 1, arrived);
      assert.equal(root.dataset.arrived, undefined, arrived);
    }
    for (const arrived of ['left', 'right', 'logout']) {
      await openChambers({ settings: { sound: true }, arrived });
      assert.equal(sounds('page').length, 0, arrived);
    }
    await openChambers({ arrived: 'flip-fwd' });
    assert.equal(sounds('page').length, 0, 'without «Звуки»');
  });
});

describe('fx.js in a page: the living courtyard (M10.3)', () => {
  const doorLink = (place = 'treasury', href = '/saeckel/') => {
    const link = new FakeLink(href, 'door');
    link.dataset.door = place;
    return link;
  };

  test('a door: open at once with its creak, the zoom into its middle, the page at 1,7 s', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const court = courtyard();
    const { press, root, flag, assigned } = await openChambers({
      settings: { anim: true, sound: true },
      court,
    });
    assert.equal(press(doorLink()).defaultPrevented, true);
    assert.ok(root.classList.contains('go-door'));
    assert.deepEqual(
      court.doors.map((door) => door.classList.contains('open')),
      [true, false],
      'the door drawn, not the one of the phone',
    );
    assert.deepEqual(
      court.doors.map((door) => door.classList.contains('wake')),
      [true, false],
      'pressed before the page has loaded, the door asks for its frame',
    );
    // The middle of the door in per cent of the map: 615 and 501,5 px of 1536×1024.
    const [x, y] = court.inner.style.transformOrigin.split(' ').map((v) => parseFloat(v));
    assert.ok(Math.abs(x! - (615 / 1536) * 100) < 0.01, String(x));
    assert.ok(Math.abs(y! - (501.5 / 1024) * 100) < 0.01, String(y));
    assert.equal(flag('hof.arrive')?.fx, 'door');
    t.mock.timers.tick(0);
    assert.equal(sounds('door').length, 1, 'the creak in the frame of the press');
    t.mock.timers.tick(1699);
    assert.deepEqual(assigned, []);
    t.mock.timers.tick(1);
    assert.deepEqual(assigned, [`${ORIGIN}/saeckel/`]);
  });

  test('a door not seen: into the dark at once, 0,5 s, the door stays closed', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    // Below the part of the map that is drawn (as on a phone held across).
    const court = courtyard({ left: 722, top: 640, right: 776, bottom: 750 });
    const { press, root, assigned } = await openChambers({ settings: { anim: true }, court });
    assert.equal(press(doorLink()).defaultPrevented, true);
    assert.ok(root.classList.contains('go-dark'));
    assert.ok(!root.classList.contains('go-door'));
    assert.ok(court.doors.every((door) => !door.classList.contains('open')));
    assert.equal(court.inner.style.transformOrigin, '');
    t.mock.timers.tick(499);
    assert.deepEqual(assigned, []);
    t.mock.timers.tick(1);
    assert.deepEqual(assigned, [`${ORIGIN}/saeckel/`]);
  });

  test('a second press on the door: the browser follows the link at once', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { press, assigned } = await openChambers({
      settings: { anim: true },
      court: courtyard(),
    });
    const link = doorLink();
    press(link);
    t.mock.timers.tick(300);
    assert.equal(press(link).defaultPrevented, false);
    t.mock.timers.tick(2000);
    assert.deepEqual(assigned, [], 'nothing follows the link after the browser');
  });

  test('without «Анимации» the door goes at once; with «Звуки» it creaks on the next page', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (const reduced of [false, true]) {
      const court = courtyard();
      const page = await openChambers({
        settings: { anim: reduced, sound: true },
        court,
        reduced,
      });
      assert.equal(page.press(doorLink()).defaultPrevented, false, `reduced ${reduced}`);
      assert.deepEqual([...page.root.classList.names], [], `reduced ${reduced}`);
      assert.ok(court.doors.every((door) => !door.classList.contains('open')));
      assert.equal(page.flag('hof.arrive')?.fx, 'door');
      t.mock.timers.tick(0);
      assert.equal(sounds('door').length, 0, 'not here');
    }
    await openChambers({ settings: { sound: true }, arrived: 'door' });
    assert.equal(sounds('door').length, 1, 'on the next page');
    await openChambers({ settings: { anim: true, sound: true }, arrived: 'door' });
    assert.equal(sounds('door').length, 0, 'with «Анимации» it creaked at the press');
    const none = await openChambers({ court: courtyard() });
    assert.equal(none.press(doorLink()).defaultPrevented, false);
    assert.equal(none.flag('hof.arrive'), null);
  });

  test('back from the back/forward cache: the door closed, no zoom point, nothing followed', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const court = courtyard();
    const { press, root, assigned, backFromCache } = await openChambers({
      settings: { anim: true },
      court,
    });
    press(doorLink());
    backFromCache();
    assert.deepEqual([...root.classList.names], ['fx-on']);
    assert.ok(court.doors.every((door) => !door.classList.contains('open')));
    assert.equal(court.inner.style.transformOrigin, '');
    t.mock.timers.tick(5000);
    assert.deepEqual(assigned, []);
  });

  test('the frames of the courtyard after the map: the water, the banners and the doors at load, the leaves once those are there', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const court = courtyard();
    const { loaded } = await openChambers({ settings: { anim: true }, court });
    const loops = [court.fountain, ...court.banners, ...court.doors];
    assert.ok(
      [...loops, ...court.leaves].every((layer) => !layer.classList.contains('wake')),
      'nothing before load',
    );
    const from = images.asked.length;
    images.hold = true;
    t.after(() => {
      images.hold = false;
      images.held = [];
    });
    loaded();
    await settle();
    assert.ok(loops.every((layer) => layer.classList.contains('wake')));
    assert.deepEqual(images.asked.slice(from), [
      'fx-fountain.webp',
      'fx-gate-l.webp',
      'fx-gate-r.webp',
      'fx-tower.webp',
      'door-treasury.webp',
      'door-treasury.webp',
    ]);
    for (const done of images.held.splice(0, 5)) done();
    await settle();
    assert.ok(
      court.leaves.every((leaf) => !leaf.classList.contains('wake')),
      'the leaves wait for the last of them',
    );
    images.held.shift()!();
    await settle();
    assert.ok(court.leaves.every((leaf) => leaf.classList.contains('wake')));
    assert.deepEqual(images.asked.slice(from + 6), [
      'fx-olive.webp',
      'fx-bush-l.webp',
      'fx-bush-r.webp',
      'fx-tree.webp',
    ]);
  });

  test('the wind and the birds: one chain each, only while the tab is seen', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    // The shortest waits: the first flock at 4 s, a gust at 14 s, the next flock 20 s later.
    t.mock.method(Math, 'random', () => 0);
    const court = courtyard();
    const { loaded, seen } = await openChambers({ settings: { anim: true, sound: true }, court });
    assert.ok(
      court.leaves.every((leaf) => !leaf.classList.contains('wake')),
      'not before load',
    );
    loaded();
    await settle();
    assert.ok(court.leaves.every((leaf) => leaf.classList.contains('wake')));
    t.mock.timers.tick(3999);
    assert.ok(!court.flock.classList.contains('fly'));
    t.mock.timers.tick(1);
    assert.ok(court.flock.classList.contains('fly'));
    court.flock.classList.remove('fly');
    t.mock.timers.tick(10_000);
    assert.equal(sounds('wind').length, 1);
    assert.equal(court.leaves.filter((leaf) => leaf.classList.contains('gust')).length, 1);

    seen(false);
    t.mock.timers.tick(600_000);
    assert.equal(sounds('wind').length, 1, 'nothing while hidden');
    assert.ok(!court.flock.classList.contains('fly'));
    seen(true);
    t.mock.timers.tick(10_000);
    assert.ok(court.flock.classList.contains('fly'), 'the flock 20 s after the last one');
    t.mock.timers.tick(4_000);
    assert.equal(sounds('wind').length, 2, 'the gust 14 s after the last one');
  });

  test('without «Анимации» or with less motion: no frames, no birds; the wind still sounds with «Звуки»', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.mock.method(Math, 'random', () => 0);
    for (const reduced of [false, true]) {
      const court = courtyard();
      const { loaded, root, hide } = await openChambers({
        settings: { anim: reduced, sound: true },
        court,
        reduced,
      });
      loaded();
      await settle();
      t.mock.timers.tick(14_000);
      hide();
      assert.ok(!root.classList.contains('fx-on'));
      assert.ok(
        court.leaves.every((leaf) => leaf.classList.names.size === 3),
        'not woken',
      );
      assert.ok(!court.flock.classList.contains('fly'));
      assert.equal(sounds('wind').length, 1, `reduced ${reduced}`);
    }
    const silent = await openChambers({ court: courtyard() });
    silent.loaded();
    t.mock.timers.tick(600_000);
    assert.equal(sounds('wind').length, 0);
  });

  test('«Анимации» switched on in my chambers, then Back: the crowns wake once, the chains stay one each', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    t.mock.method(Math, 'random', () => 0);
    const court = courtyard();
    const local = memory();
    const page = await openChambers({ court, local });
    page.loaded();
    await settle();
    assert.ok(court.leaves.every((leaf) => !leaf.classList.contains('wake')));
    // In my chambers «Анимации» are switched on; Back brings the courtyard from the cache.
    local.setItem('hof.fx', JSON.stringify({ anim: true }));
    const before = images.made;
    page.backFromCache();
    await settle();
    assert.ok(court.leaves.every((leaf) => leaf.classList.contains('wake')));
    // The water, three banners, two doors (the computer's and the phone's) and four crowns.
    assert.equal(images.made - before, 10, 'each layer asked for once');
    page.backFromCache();
    await settle();
    assert.equal(images.made - before, 10, 'not again');
    // One flock at 4 s, one gust at 14 s: the chains are not doubled.
    t.mock.timers.tick(14_000);
    assert.equal(court.leaves.filter((leaf) => leaf.classList.contains('gust')).length, 1);
    assert.ok(court.flock.classList.contains('fly'));
  });

  test('less motion asked for, then not: the crowns wake then', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const court = courtyard();
    const page = await openChambers({ settings: { anim: true }, court, reduced: true });
    page.loaded();
    await settle();
    assert.ok(court.leaves.every((leaf) => !leaf.classList.contains('wake')));
    const before = images.made;
    page.reduce(false);
    await settle();
    assert.ok(court.leaves.every((leaf) => leaf.classList.contains('wake')));
    page.reduce(true);
    page.reduce(false);
    await settle();
    // Each layer once: the water, three banners, two doors and four crowns.
    assert.equal(images.made - before, 10);
  });

  test('the fountain: the next loop on each visit, 2 s to come up, after an action of the person', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const local = memory();
    const loops = [];
    for (let visit = 0; visit < 4; visit += 1) {
      await openChambers({ settings: { sound: true }, court: courtyard(), local });
      const [water] = sounds('fountain');
      assert.equal(water?.paused, false);
      assert.equal(water?.loop, true);
      assert.equal(wiresOf(water).gain.gain.value, 0.8);
      loops.push(water.src);
    }
    assert.deepEqual(
      loops,
      [1, 2, 3, 1].map((n) => `/static/sounds/fountain-${n}.m4a`),
    );

    // Before the person has acted on the page: nothing yet, then the next loop.
    const waiting = await openChambers({
      settings: { sound: true },
      court: courtyard(),
      local,
      active: false,
    });
    assert.equal(sounds('fountain').length, 0);
    waiting.act();
    await settle();
    assert.deepEqual(
      sounds('fountain').map((audio) => audio.src),
      ['/static/sounds/fountain-2.m4a'],
    );

    await openChambers({ court: courtyard() });
    assert.equal(sounds('fountain').length, 0, 'without «Звуки»');
    await openChambers({ settings: { sound: true } });
    assert.equal(sounds('fountain').length, 0, 'not on another page');
  });
});

describe('fx.js in a page: the cats and the gate (M10.4)', () => {
  test('a cat: the meow and, with «Анимации», the other pose for as long as the sound', async () => {
    const cat = new FakeThing('meow');
    const page = await openChambers({ settings: { anim: true, sound: true }, elements: { cat } });
    page.poke(cat);
    assert.equal(sounds('meow').length, 1);
    assert.ok(cat.classList.contains('meow'));
    // The fake sound is 100 s long and its length is known at once.
    assert.equal(cat.style.values.get('--pose'), '100s');

    const purring = new FakeThing('purr');
    const chambers = await openChambers({ settings: { anim: true }, elements: { purring } });
    chambers.poke(purring);
    assert.equal(sounds('purr').length, 0, 'without «Звуки» no sound');
    assert.equal(purring.style.values.get('--pose'), '1.2s', 'and 1,2 s of the pose');

    const still = new FakeThing('meow');
    const quiet = await openChambers({ settings: { sound: true }, elements: { still } });
    quiet.poke(still);
    assert.equal(sounds('meow').length, 1, 'only the sound');
    assert.ok(!still.classList.contains('meow'));
  });

  // M13.7: a cat takes no press until its sound and its pose are over; one meow on a page at a time.
  test('ten presses on a cat: one meow, one pose; again once its sound and its pose are over', async () => {
    const cat = new FakeThing('meow');
    const page = await openChambers({ settings: { anim: true, sound: true }, elements: { cat } });
    const poses = () => cat.style.values.size;
    for (let press = 0; press < 10; press += 1) page.poke(cat);
    assert.equal(sounds('meow').length, 1);
    cat.style.values.clear();
    page.poke(cat);
    assert.equal(poses(), 0, 'no pose started again');
    sounds('meow')[0]!.fire('ended');
    page.poke(cat);
    assert.equal(sounds('meow').length, 1, 'the pose still on');
    cat.fire('animationend', 'pose');
    page.poke(cat);
    assert.equal(sounds('meow').length, 2);
    assert.equal(poses(), 1);
    // The end of another animation of the cat is not the end of its pose.
    sounds('meow')[1]!.fire('ended');
    cat.fire('animationend', 'something');
    page.poke(cat);
    assert.equal(sounds('meow').length, 2);
  });

  test('two cats of a page: one meow; the other takes its pose silently', async () => {
    const first = new FakeThing('meow');
    const second = new FakeThing('meow');
    const page = await openChambers({
      settings: { anim: true, sound: true },
      elements: { first, second },
    });
    page.poke(first);
    page.poke(second);
    assert.equal(sounds('meow').length, 1);
    assert.ok(second.classList.contains('meow'), 'the second cat in its pose');
    assert.equal(second.style.values.get('--pose'), '1.2s', 'for 1,2 s, silently');
  });

  test('the meow over by an error or a refused play(): the next press meows', async () => {
    const cat = new FakeThing('meow');
    const page = await openChambers({ settings: { sound: true }, elements: { cat } });
    page.poke(cat);
    sounds('meow')[0]!.fire('error');
    page.poke(cat);
    assert.equal(sounds('meow').length, 2, 'after an error');
    sounds('meow')[1]!.fire('pause');
    FakeAudio.refuse = true;
    page.poke(cat);
    await settle();
    FakeAudio.refuse = false;
    page.poke(cat);
    assert.equal(sounds('meow').length, 4, 'after a refused play()');
    // A late event of an old sound frees nothing.
    sounds('meow')[0]!.fire('ended');
    page.poke(cat);
    assert.equal(sounds('meow').length, 4);
  });

  test('a pose that never says it ended: the cat is free after 5 s', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const cat = new FakeThing('meow');
    const page = await openChambers({ settings: { anim: true, sound: true }, elements: { cat } });
    page.poke(cat);
    sounds('meow')[0]!.fire('ended');
    t.mock.timers.tick(4999);
    page.poke(cat);
    assert.equal(sounds('meow').length, 1);
    t.mock.timers.tick(1);
    page.poke(cat);
    assert.equal(sounds('meow').length, 2);
  });

  test('the purring cat: no press until its purr is over; not counted with the meows', async () => {
    const purring = new FakeThing('purr');
    const cat = new FakeThing('meow');
    const page = await openChambers({ settings: { sound: true }, elements: { purring, cat } });
    page.poke(purring);
    page.poke(purring);
    assert.equal(sounds('purr').length, 1);
    page.poke(cat);
    assert.equal(sounds('meow').length, 1, 'a meow while purring');
    sounds('purr')[0]!.fire('ended');
    page.poke(purring);
    assert.equal(sounds('purr').length, 2);
  });

  test('back from the back/forward cache: a cat busy before is free', async () => {
    const cat = new FakeThing('meow');
    const page = await openChambers({ settings: { anim: true, sound: true }, elements: { cat } });
    page.poke(cat);
    page.backFromCache();
    page.poke(cat);
    assert.equal(sounds('meow').length, 2);
  });

  test('a press on a control inside the thing, or on a thing fx.js does not know: nothing', async () => {
    const page = await openChambers({ settings: { anim: true, sound: true } });
    const control = new FakeThing('meow', true);
    page.poke(control);
    const dragon = new FakeThing('dragon');
    page.poke(dragon);
    assert.equal(FakeAudio.made.length, 0);
    assert.ok(!control.classList.contains('meow') && !dragon.classList.contains('meow'));
  });

  test('the gate of the founding opens as the form goes, which is not held; only with «Анимации»', async () => {
    const gate = new FakeElement();
    const page = await openChambers({ settings: { anim: true }, elements: { '.gate-open': gate } });
    assert.equal(page.send(new FakeForm('/setup', 'setup')).defaultPrevented, false);
    assert.ok(gate.classList.contains('open'));
    assert.equal(page.flag('hof.after')?.act, 'setup');

    const closed = new FakeElement();
    const off = await openChambers({
      settings: { sound: true },
      elements: { '.gate-open': closed },
    });
    assert.equal(off.send(new FakeForm('/setup', 'setup')).defaultPrevented, false);
    assert.ok(!closed.classList.contains('open'));
    // The sign-in leaves its flag and opens nothing.
    const login = await openChambers({ settings: { anim: true } });
    assert.equal(login.send(new FakeForm('/login', 'login')).defaultPrevented, false);
    assert.equal(login.flag('hof.after')?.act, 'login');
  });

  test('signed in or founded: two rustles of cloth, at 0 and 0,6 s, where the banner is drawn', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    for (const arrived of ['login', 'setup']) {
      await openChambers({
        settings: { sound: true },
        arrived,
        elements: { '.banner': new FakeThing(null) },
      });
      assert.equal(sounds('banner').length, 1, arrived);
      t.mock.timers.tick(599);
      assert.equal(sounds('banner').length, 1, arrived);
      t.mock.timers.tick(1);
      assert.equal(sounds('banner').length, 2, arrived);
    }
    // The phone: no banner, no rustle; after «Забрать ключ» none either.
    await openChambers({ settings: { sound: true }, arrived: 'login' });
    await openChambers({
      settings: { sound: true },
      arrived: 'key',
      elements: { '.banner': new FakeThing(null) },
    });
    t.mock.timers.tick(1000);
    assert.equal(sounds('banner').length, 0);
  });

  test('back from the back/forward cache: the gate closed, the cat in its pose no more', async () => {
    const gate = new FakeElement();
    const cat = new FakeThing('meow');
    const page = await openChambers({
      settings: { anim: true },
      elements: { '.gate-open': gate, cat },
    });
    page.send(new FakeForm('/setup', 'setup'));
    page.poke(cat);
    // M12.7: and the banner that still waited for its cloth when the page was put away.
    page.root.classList.add('unroll', 'unroll-wait', 'key-off', 'spent');
    page.backFromCache();
    assert.ok(!gate.classList.contains('open'));
    assert.ok(!cat.classList.contains('meow'));
    assert.deepEqual([...page.root.classList.names], ['fx-on']);
  });
});

describe('fx.js in a page: Säckel (M10.5)', () => {
  // «Разложить» and «+ Доход» of the treasury, as the server draws them.
  const treasuryLinks = () => ({
    assign: new FakeLink('/saeckel/assign', 'flip-fwd-phone'),
    income: new FakeLink('/saeckel/income', 'flip-fwd-phone'),
  });

  test('the chest: a creak; with «Анимации» open, closed by the next press; without, only the creak', async () => {
    const chest = new FakeThing('chest');
    const page = await openChambers({ settings: { anim: true, sound: true }, elements: { chest } });
    assert.equal(page.poke(chest).defaultPrevented, false);
    assert.ok(chest.classList.contains('open'));
    page.poke(chest);
    assert.ok(!chest.classList.contains('open'));
    assert.equal(sounds('chest').length, 2);

    const still = new FakeThing('chest');
    const off = await openChambers({ settings: { sound: true }, elements: { still } });
    off.poke(still);
    assert.equal(sounds('chest').length, 1);
    assert.ok(!still.classList.contains('open'));
    const reduced = await openChambers({
      settings: { anim: true },
      reduced: true,
      elements: { still },
    });
    reduced.poke(still);
    assert.ok(!still.classList.contains('open'));
    assert.equal(FakeAudio.made.length, 0, 'without «Звуки» no creak');
  });

  test('«Разложить» and «+ Доход» beside the chest: never the chest, never held, silent — the coins come after the money is written', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const chest = new FakeThing('chest');
    const computer = await openChambers({
      settings: { anim: true, sound: true },
      elements: { chest },
    });
    const { assign, income } = treasuryLinks();
    assert.equal(computer.press(assign).defaultPrevented, false);
    assert.equal(computer.press(income).defaultPrevented, false);
    assert.equal(FakeAudio.made.length, 0, 'no coins, no creak');
    assert.ok(!chest.classList.contains('open'));
    assert.equal(computer.flag('hof.arrive'), null);
    assert.deepEqual([...computer.root.classList.names], ['fx-on']);

    // On the phone both turn the page, as in M10.2; no coins.
    const phone = await openChambers({ settings: { anim: true, sound: true }, phone: true });
    assert.equal(phone.press(treasuryLinks().assign).defaultPrevented, true);
    assert.equal(phone.flag('hof.arrive')?.fx, 'flip-fwd');
    t.mock.timers.tick(500);
    assert.equal(sounds('coins').length, 0);
  });

  test('the cat at the empty pouches: a sniff at 0 and 1,5 s; a press meanwhile does nothing (M13.7)', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const cat = new FakeThing('sniff');
    const page = await openChambers({ settings: { anim: true, sound: true }, elements: { cat } });
    page.poke(cat);
    assert.equal(sounds('sniff').length, 1);
    assert.ok(cat.classList.contains('sniffing'));
    t.mock.timers.tick(700);
    page.poke(cat);
    assert.equal(sounds('sniff').length, 1, 'a press while sniffing: nothing');
    t.mock.timers.tick(800);
    assert.equal(sounds('sniff').length, 2, 'the second sniff of the first press');
    t.mock.timers.tick(1499);
    page.poke(cat);
    assert.equal(sounds('sniff').length, 2, 'still sniffing at 2,999 s');
    t.mock.timers.tick(1);
    page.poke(cat);
    assert.equal(sounds('sniff').length, 3, 'free at 3 s: sniffing again');
    // That sniffing over before the next page.
    t.mock.timers.tick(3000);

    const still = new FakeThing('sniff');
    const off = await openChambers({ settings: { sound: true }, elements: { still } });
    off.poke(still);
    t.mock.timers.tick(1500);
    off.poke(still);
    assert.equal(sounds('sniff').length, 2, 'only the sniffs, and none more meanwhile');
    assert.ok(!still.classList.contains('sniffing'));
  });

  test('money written: the coins on the next page, also without «Анимации»; after nothing else', async () => {
    for (const arrived of ['expense', 'income', 'assign', 'transfer']) {
      const { root } = await openChambers({ settings: { sound: true }, arrived });
      assert.equal(sounds('coins').length, 1, arrived);
      assert.equal(root.dataset.arrived, undefined, arrived);
    }
    for (const arrived of ['logout', 'login', 'key', 'page', 'door', 'flip-fwd']) {
      await openChambers({ settings: { anim: true, sound: true }, arrived });
      assert.equal(sounds('coins').length, 0, arrived);
    }
    await openChambers({ settings: { anim: true }, arrived: 'expense' });
    assert.equal(sounds('coins').length, 0, 'without «Звуки»');
  });

  test('a form of money leaves the flag of its act, never held; «В кладовую» after it takes it away', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['Date'], now: 3_000_000 });
    const page = await openChambers({ settings: { anim: true, sound: true } });
    for (const [action, act] of [
      ['/saeckel/pouches/3/expense', 'expense'] as const,
      ['/saeckel/income', 'income'],
      ['/saeckel/assign', 'assign'],
      ['/saeckel/transfer', 'transfer'],
    ]) {
      assert.equal(page.send(new FakeForm(action, act)).defaultPrevented, false, act);
      assert.deepEqual(page.flag('hof.after'), { act, action, at: 3_000_000 });
    }
    assert.equal(page.send(new FakeForm('/saeckel/pouches/3/archive')).defaultPrevented, false);
    assert.equal(page.flag('hof.after'), null);
    // Sent twice: the second sending is held by the guard, one record.
    const expense = new FakeForm('/saeckel/pouches/3/expense', 'expense');
    assert.equal(page.send(expense).defaultPrevented, false);
    assert.equal(page.send(expense).defaultPrevented, true);
  });

  test('back from the back/forward cache: the chest closed, the cat still, no sniff to come', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const chest = new FakeThing('chest');
    const cat = new FakeThing('sniff');
    const page = await openChambers({
      settings: { anim: true, sound: true },
      elements: { chest, cat },
    });
    page.poke(chest);
    page.poke(cat);
    page.root.classList.add('spent');
    page.backFromCache();
    assert.ok(!chest.classList.contains('open'));
    assert.ok(!cat.classList.contains('sniffing'));
    assert.deepEqual([...page.root.classList.names], ['fx-on']);
    t.mock.timers.tick(2000);
    assert.equal(sounds('sniff').length, 1);
  });
});

// M13.8: on a device that has never kept its settings the cats take their poses at a press — only
// the cats: no sound, no other animation, nothing held, nothing kept. Settings once kept, also
// «Анимации» left off, decide as before; less motion and a storage that cannot be read keep the
// cats still.
describe('fx.js in a page: the cats on a new device (M13.8)', () => {
  test('a new device: `cat-on`, not `fx-on`; a cat takes its pose silently, nothing is kept', async () => {
    const cat = new FakeThing('meow');
    const page = await openChambers({ settings: null, elements: { cat } });
    assert.deepEqual([...page.root.classList.names], ['cat-on']);
    page.poke(cat);
    assert.ok(cat.classList.contains('meow'));
    assert.equal(cat.style.values.get('--pose'), '1.2s');
    assert.equal(FakeAudio.made.length, 0, 'no sound: «Звуки» are off');
    assert.equal(page.local.getItem('hof.fx'), null, 'no settings written for the person');
  });

  test('a new device: ten presses — one pose; again once it is over (M13.7)', async () => {
    const cat = new FakeThing('meow');
    const page = await openChambers({ settings: null, elements: { cat } });
    for (let press = 0; press < 10; press += 1) page.poke(cat);
    assert.equal(cat.style.values.size, 1);
    cat.style.values.clear();
    page.poke(cat);
    assert.equal(cat.style.values.size, 0, 'busy: no pose started again');
    cat.fire('animationend', 'pose');
    page.poke(cat);
    assert.equal(cat.style.values.size, 1, 'free once the pose is over');
    assert.equal(FakeAudio.made.length, 0);
  });

  test('a new device: the purring cat and the cat at the empty pouches too; the chest stays shut', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const purring = new FakeThing('purr');
    const sniffing = new FakeThing('sniff');
    const chest = new FakeThing('chest');
    const page = await openChambers({ settings: null, elements: { purring, sniffing, chest } });
    page.poke(purring);
    page.poke(sniffing);
    page.poke(chest);
    assert.ok(purring.classList.contains('meow'));
    assert.ok(sniffing.classList.contains('sniffing'));
    assert.ok(!chest.classList.contains('open'), 'the chest is not a cat: «Анимации» only');
    assert.equal(FakeAudio.made.length, 0);
    t.mock.timers.tick(3000);
  });

  test('a new device: the courtyard stays still, links and forms are not held', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.mock.method(Math, 'random', () => 0);
    const court = courtyard();
    const page = await openChambers({ settings: null, court });
    page.loaded();
    await settle();
    t.mock.timers.tick(14_000);
    assert.deepEqual([...page.root.classList.names], ['cat-on']);
    assert.ok(
      court.leaves.every((leaf) => leaf.classList.names.size === 3),
      'not woken',
    );
    assert.ok(!court.flock.classList.contains('fly'));
    assert.equal(page.press(new FakeLink('/admin/users', 'left', true)).defaultPrevented, false);
    const door = new FakeLink('/saeckel/', 'door');
    door.dataset.door = 'treasury';
    assert.equal(page.press(door).defaultPrevented, false);
    assert.equal(page.flag('hof.arrive'), null);
    const logout = new FakeForm('/logout', 'logout');
    assert.equal(page.send(logout).defaultPrevented, false, 'the way out goes at once');
    t.mock.timers.tick(0);
    assert.ok(!logout.frames.classList.contains('open'));
    assert.equal(page.net.length, 0, 'nothing fetched');
    assert.equal(page.flag('hof.after'), null);
    page.hide();
  });

  test('«Анимации» kept off: the cat stays still; kept on: it takes its pose with `fx-on`', async () => {
    const still = new FakeThing('meow');
    const off = await openChambers({ settings: { anim: false }, elements: { still } });
    off.poke(still);
    assert.ok(!still.classList.contains('meow'));
    assert.deepEqual([...off.root.classList.names], []);

    const cat = new FakeThing('meow');
    const on = await openChambers({ settings: { anim: true }, elements: { cat } });
    on.poke(cat);
    assert.ok(cat.classList.contains('meow'));
    assert.deepEqual([...on.root.classList.names], ['fx-on']);
  });

  test('less motion: still on a new device, also when it is asked for later; free again after', async () => {
    const cat = new FakeThing('meow');
    const page = await openChambers({ settings: null, reduced: true, elements: { cat } });
    assert.deepEqual([...page.root.classList.names], []);
    page.poke(cat);
    assert.ok(!cat.classList.contains('meow'));

    const later = new FakeThing('meow');
    const asked = await openChambers({ settings: null, elements: { later } });
    asked.reduce(true);
    assert.deepEqual([...asked.root.classList.names], []);
    asked.poke(later);
    assert.ok(!later.classList.contains('meow'));
    asked.reduce(false);
    assert.deepEqual([...asked.root.classList.names], ['cat-on']);
  });

  test('settings that cannot be read are not a new device: the cat stays still', async () => {
    for (const stored of ['{', 'null', '{"anim":"yes"}', '[]']) {
      const local = memory();
      local.setItem('hof.fx', stored);
      const cat = new FakeThing('meow');
      const page = await openChambers({ settings: null, local, elements: { cat } });
      page.poke(cat);
      assert.ok(!cat.classList.contains('meow'), stored);
      assert.deepEqual([...page.root.classList.names], [], stored);
    }
    const cat = new FakeThing('meow');
    const blocked = await openChambers({ settings: null, blocked: true, elements: { cat } });
    blocked.poke(cat);
    assert.ok(!cat.classList.contains('meow'), 'localStorage out of reach');
    assert.deepEqual([...blocked.root.classList.names], []);
  });

  test('any setting changed is a choice: «Звуки» on with «Анимации» left off — the cat meows, still', async () => {
    const cat = new FakeThing('meow');
    const page = await openChambers({ settings: null, elements: { cat } });
    await page.change(page.inputs.sound, true);
    assert.deepEqual([...page.root.classList.names], []);
    const kept = JSON.parse(page.local.getItem('hof.fx') ?? 'null') as Settings | null;
    assert.equal(kept?.anim, false);
    page.poke(cat);
    assert.equal(sounds('meow').length, 1);
    assert.ok(!cat.classList.contains('meow'));
  });

  test('«Анимации» on, out through the gate, in again: the cats of the sign-in and of the court take their poses', async () => {
    const local = memory();
    const chambers = await openChambers({ settings: null, local });
    await chambers.change(chambers.inputs.anim, true);
    assert.deepEqual([...chambers.root.classList.names], ['fx-on']);
    // The sign-in, and the courtyard after it: the same storage, nothing written meanwhile.
    for (const name of ['the sign-in', 'the courtyard']) {
      const cat = new FakeThing('meow');
      const page = await openChambers({ settings: null, local, elements: { cat } });
      page.poke(cat);
      assert.ok(cat.classList.contains('meow'), name);
      assert.deepEqual([...page.root.classList.names], ['fx-on'], name);
    }
    // A new device signed out (the ordinary form, nothing fetched): still a new device.
    const fresh = memory();
    const before = await openChambers({ settings: null, local: fresh });
    assert.equal(before.send(new FakeForm('/logout', 'logout')).defaultPrevented, false);
    const cat = new FakeThing('meow');
    const signIn = await openChambers({ settings: null, local: fresh, elements: { cat } });
    signIn.poke(cat);
    assert.ok(cat.classList.contains('meow'));
    assert.deepEqual([...signIn.root.classList.names], ['cat-on']);
  });

  test('back from the back/forward cache: settings kept meanwhile on another page decide', async () => {
    const cat = new FakeThing('meow');
    const page = await openChambers({ settings: null, elements: { cat } });
    page.local.setItem('hof.fx', JSON.stringify({ anim: false }));
    page.backFromCache();
    assert.deepEqual([...page.root.classList.names], []);
    page.poke(cat);
    assert.ok(!cat.classList.contains('meow'));
  });
});

// Prototype A of M14 (Issue #165): drive.js opens the views of Двор and Säckel in one document.
// The way away by a link does not wait for the next page: the link is left to Turbo at once, its
// render waits (hold) as long as the animation; the view comes in as its link says; the music goes
// on in the same player; the courtyard of the view gone lets go of its water and timers.
describe('fx.js in a page: the views of one document (Turbo, M14)', () => {
  test('a page turned: the request goes at once, the render waits 0,5 s, the view comes in', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const drive = { holds: [] as number[] };
    const { press, root, flag, assigned, render } = await openChambers({
      settings: { anim: true, sound: true },
      drive,
    });
    const history = new FakeLink('/saeckel/history', 'flip-fwd');
    assert.equal(press(history).defaultPrevented, false, 'Turbo follows the link at once');
    assert.ok(root.classList.contains('go-left'));
    assert.deepEqual(drive.holds, [500]);
    assert.equal(flag('hof.arrive'), null, 'no flag: the next page is not loaded by the browser');
    t.mock.timers.tick(1000);
    assert.deepEqual(assigned, [], 'nothing followed by the script');
    render();
    assert.ok(!root.classList.contains('go-left'));
    assert.ok(root.classList.contains('from-right'));
    assert.equal(sounds('page').length, 1, 'the rustle of the page that came');
  });

  test('a second press while it goes away: no wait; a link without an effect comes plain', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const drive = { holds: [] as number[] };
    const { press, root, render } = await openChambers({ settings: { anim: true }, drive });
    press(new FakeLink('/saeckel/history', 'flip-fwd'));
    press(new FakeLink('/saeckel/', 'flip-back'));
    assert.deepEqual(drive.holds, [500, 0]);
    render();
    assert.ok(root.classList.contains('from-left'), 'as the link pressed last says');
    assert.ok(!root.classList.contains('go-left'));

    press(new FakeLink('/saeckel/pouches/1'));
    assert.deepEqual(drive.holds, [500, 0, 0]);
    root.classList.remove('from-left');
    render();
    assert.deepEqual([...root.classList.names], ['fx-on'], 'no arrival');
  });

  test('a door to a view: the zoom while Turbo asks, 1,7 s of render held, out of the dark', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const drive = { holds: [] as number[] };
    const court = courtyard();
    const { press, root, render } = await openChambers({
      settings: { anim: true },
      court,
      drive,
    });
    const link = new FakeLink('/saeckel/', 'door');
    link.dataset.door = 'treasury';
    assert.equal(press(link).defaultPrevented, false);
    assert.ok(root.classList.contains('go-door'));
    assert.deepEqual(drive.holds, [1700]);
    render();
    assert.ok(root.classList.contains('from-door'));
    assert.ok(!root.classList.contains('go-door'));
  });

  test('Back while the page goes away: no arrival of the link', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const drive = { holds: [] as number[] };
    const { press, root, render, restore } = await openChambers({
      settings: { anim: true },
      drive,
    });
    press(new FakeLink('/saeckel/history', 'flip-fwd'));
    restore();
    assert.ok(!root.classList.contains('go-left'));
    render();
    assert.deepEqual([...root.classList.names], ['fx-on']);
  });

  test('one player of music through the views; no place kept in a storage', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const drive = { holds: [] as number[] };
    const { press, render, hide } = await openChambers({
      settings: { music: true },
      active: true,
      drive,
    });
    await settle();
    assert.equal(playing().length, 1);
    for (const href of ['/saeckel/', '/saeckel/history', '/']) {
      press(new FakeLink(href, 'flip-fwd'));
      render();
      await settle();
    }
    assert.equal(pieces().length, 1, 'no new player');
    assert.equal(playing().length, 1);
    hide();
    assert.equal(
      (
        globalThis as unknown as { window: { sessionStorage: { getItem: (k: string) => unknown } } }
      ).window.sessionStorage.getItem('hof.music'),
      null,
    );
  });

  // M14.3: «Записать трату» goes through Turbo; drive.js says on which view its answer arrived.
  test('a form Turbo sends: no flag, once; the coins and the record come with the view of its answer', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const drive = { holds: [] as number[], sends: true };
    const mark = new FakeElement();
    const { send, flag, root, render } = await openChambers({
      settings: { anim: true, sound: true },
      elements: { 'mark.move': mark },
      drive,
    });
    const expense = new FakeForm('/saeckel/pouches/1/expense', 'expense');
    assert.equal(send(expense).defaultPrevented, false, 'left to Turbo');
    assert.equal(flag('hof.after'), null, 'no flag: the answer comes to this document');
    assert.equal(send(expense).defaultPrevented, true, 'the second sending is held');
    // A refusal (400) or any other view: nothing rings.
    render();
    assert.equal(sounds('coins').length, 0);
    assert.ok(!root.classList.contains('spent'));
    // The view the answer led to (drive.js sets data-arrived).
    root.dataset.arrived = 'expense';
    render();
    assert.equal(sounds('coins').length, 1);
    assert.ok(root.classList.contains('spent'), 'the record is written in');
    assert.equal(root.dataset.arrived, undefined);
    render();
    assert.equal(sounds('coins').length, 1, 'once');
    assert.ok(!root.classList.contains('spent'), 'gone with its view');
  });

  test('the courtyard of the view gone lets go of its water and its timers', async (t: TestContext) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
    const drive = { holds: [] as number[] };
    const court = courtyard();
    const { render, seen } = await openChambers({
      settings: { anim: true, sound: true },
      court,
      active: true,
      drive,
    });
    const [water] = sounds('fountain');
    assert.equal(water?.paused, false);
    render();
    assert.equal(water?.paused, true, 'the water of the courtyard stops with its view');
    // The timers of the wind and the birds are let go: nothing gusts or flies on the next view.
    seen(false);
    seen(true);
    t.mock.timers.tick(200_000);
    assert.ok(court.leaves.every((leaf) => !leaf.classList.contains('gust')));
    assert.ok(!court.flock.classList.contains('fly'));

    // Back to a courtyard: the next loop of the water.
    render(courtyard());
    assert.equal(sounds('fountain').filter((audio) => !audio.paused).length, 1);
  });
});
