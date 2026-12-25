// The simulation of a push (spec/14-push.md), in place of its diagram where
// there are scripts: two devices and what's between them, a step at a time.
// This is all it says and shows; scripts/push.ts moves it. Everything is in the
// page from the start, so its links are checked like any others.

/** The two ways a push goes. */
type Route = 'phone' | 'web';

/** Something said, in HTML: the same on both routes, or a text for each. */
type Text = string | Record<Route, string>;

interface Step {
  title: string;
  text: Text;
}

const to = (id: string, name: string) => `<a href="#${id}">${name}</a>`;

const STEPS: Step[] = [
  {
    title: 'Ivy turns on notifications',
    text: {
      phone: 'Ivy wants to hear of mentions, even while the app is closed. Press <strong>Turn on</strong> on the phone.',
      web: 'Ivy wants to hear of mentions, even while the web app is closed. Press <strong>Turn on</strong> in the browser.',
    },
  },
  {
    title: 'The app gets a target',
    text: {
      phone: `The app makes its keys, and gets a token for this phone from Apple or Google. It sends the token and one public key to its developer’s gateway, which answers with a URL. The URL and the app’s keys are its ${to('2-targets', 'target')}.`,
      web: `The app makes a key to sign pushes with, and subscribes. The browser makes the keys that open them, and its push service gives a URL. Together they’re the app’s ${to('2-targets', 'target')}.`,
    },
  },
  {
    title: 'It registers with the relay',
    text: `The app gives the relay its target and a query: what mentions Ivy. The relay keeps this ${to('11-registering', 'registration')} for at least 30 days, and the app renews it when it’s opened.`,
  },
  {
    title: 'Ivy closes the app',
    text: 'Nothing of the app is running, and it has no connection to the relay. Now you’re Heidi: change the post if you like, and press <strong>Post</strong>.',
  },
  {
    title: 'Heidi mentions Ivy',
    text: 'The post goes to the relay as any record does. Heidi’s app does nothing about notifications, and doesn’t know if anyone gets one.',
  },
  {
    title: 'The relay seals the post',
    text: `It matches Ivy’s query. So the relay puts it in a ${to('33-the-message', 'message')}, encrypts that to the target’s keys, and pads it: every push is exactly 2,800 bytes.`,
  },
  {
    title: 'The push leaves the relay',
    text: {
      phone: `To the relay, the gateway is ${to('32-the-request', 'a push service like any other')}. The gateway checks that the push is signed with the key the app chose, and can’t open it.`,
      web: `The browser’s push service ${to('32-the-request', 'takes it')}, checks that it’s signed with the key the app chose, and can’t open it.`,
    },
  },
  {
    title: 'It reaches the device',
    text: {
      phone: `Apple and Google take pushes to an app only from its developer, which is why there’s ${to('5-gateways', 'a gateway')}. They can’t open it either.`,
      web: 'The browser takes it, though the app’s tab is closed, and wakes the app’s service worker.',
    },
  },
  {
    title: 'The app opens it',
    text: `The keys to open it are here. The app ${to('4-what-an-app-does', 'checks the record')}, Heidi’s signature too, and shows the notification. Press it.`,
  },
  {
    title: 'Ivy reads the post',
    text: 'The app opens, and queries the relay as if no push had come. The push only woke it: what the relay stores is what counts.',
  },
];

interface Fact {
  /** The step that it's known from. */
  from: number;
  /** In HTML. An `<output>` is filled in with what the reference implementation made. */
  text: string;
  /** Known only as something sealed, or not at all. */
  dark?: boolean;
  route?: Route;
}

interface Station {
  name: Text;
  /** What stands above its facts. */
  title: Text;
  facts: Fact[];
}

const made = (name: string) => `<output data-made="${name}">…</output>`;
const SEALED = `The push, sealed: ${made('sealed')}`;

const STATIONS: Record<string, Station> = {
  heidi: {
    name: 'Heidi',
    title: 'What Heidi’s app knows',
    facts: [
      { from: 0, text: 'Whom the post mentions' },
      { from: 4, text: `The post’s record: ${made('record')} bytes, with its signature` },
      { from: 4, text: 'Whether Ivy gets notifications, or where', dark: true },
    ],
  },
  relay: {
    name: 'Relay',
    title: 'What the relay knows',
    facts: [
      { from: 0, text: 'Nothing of this device yet', dark: true },
      { from: 2, text: 'Whose device it is, and its name: “Example on Ivy’s phone”', route: 'phone' },
      { from: 2, text: 'Whose device it is, and its name: “Example in Ivy’s browser”', route: 'web' },
      { from: 2, text: `Its target: the keys to seal and sign pushes with, and the URL, ${made('url')}` },
      { from: 2, text: 'What Ivy wants to hear of: the query <code>mentions</code>' },
      { from: 4, text: 'Heidi’s post, which it stores as any other' },
      { from: 5, text: `That they match, so it makes a push of ${made('size')} bytes` },
    ],
  },
  service: {
    name: { phone: 'Gateway', web: 'Push service' },
    title: { phone: 'What the gateway knows', web: 'What the browser’s push service knows' },
    facts: [
      { from: 0, text: 'Nothing of this device yet', dark: true },
      { from: 1, text: 'The phone’s token, from Apple or Google', route: 'phone' },
      { from: 1, text: 'Which browser the URL it gave is for', route: 'web' },
      { from: 1, text: `The public key that goes with what signs its pushes: ${made('vapid')}` },
      { from: 6, text: 'That the app on this device got a push, when, and from which relay’s address' },
      { from: 6, text: SEALED, dark: true },
      { from: 6, text: 'Whose device it is, what matched, or how long the message is', dark: true },
    ],
  },
  apple: {
    name: 'Apple, Google',
    title: 'What Apple or Google knows',
    facts: [
      { from: 0, text: 'Nothing of this app’s notifications yet', dark: true },
      { from: 1, text: 'That the app is on this phone, and asked for a token' },
      { from: 7, text: 'That it got a push, and when' },
      { from: 7, text: SEALED, dark: true },
      { from: 7, text: 'Who Ivy is on Ankh, what matched, or how long the message is', dark: true },
    ],
  },
  ivy: {
    name: { phone: 'Ivy’s phone', web: 'Ivy’s browser' },
    title: { phone: 'What the app on Ivy’s phone knows', web: 'What the app in Ivy’s browser knows' },
    facts: [
      { from: 0, text: 'No keys or URL yet', dark: true },
      { from: 1, text: 'The private key that opens its pushes, which it gives to nobody', route: 'phone' },
      { from: 1, text: 'The private key that opens its pushes, which the browser keeps', route: 'web' },
      { from: 1, text: 'The secret that goes with it, <code>auth</code>, which only its relays get' },
      { from: 1, text: `Its URL: ${made('url')}` },
      { from: 2, text: `Its registration’s id: ${made('id')}` },
      { from: 7, text: SEALED, dark: true },
      { from: 8, text: `What was in the push: “${made('opened')}”` },
      { from: 8, text: `Whether Heidi wrote it: ${made('valid')}` },
    ],
  },
};

const only = (route?: string) => (route ? ` data-route="${route}"` : '');
const each = (text: Text, make: (text: string, route?: Route) => string) =>
  typeof text === 'string' ? make(text) : make(text.phone, 'phone') + make(text.web, 'web');
const span = (text: Text) => each(text, (t, r) => `<span${only(r)}>${t}</span>`);

const label = (id: string) => `<button type="button" class="sim-name" data-pick="${id}" aria-pressed="false">${span(STATIONS[id]!.name)}</button>`;

const server = (id: string, units: number) => `
  <div class="sim-at sim-server" data-at="${id}"${id === 'apple' ? only('phone') : ''}>
    ${label(id)}
    <div class="rack" data-units="${units}">
      <div class="unit front"><span class="lcd"></span><i class="led"></i><i class="led"></i></div>
      ${'<div class="unit"><i class="vents"></i><i class="led"></i></div>'.repeat(units)}
    </div>
  </div>`;

/** A device's frame, with its screen. A laptop is a tablet where there's no room for one. */
const device = (id: string, screen: string) => `
  <div class="sim-at sim-device" data-at="${id}">
    <div class="lid"><i class="camera"></i><div class="screen">${screen}</div></div>
    <div class="base"></div>
    ${label(id)}
  </div>`;

const POST = '@Ivy the barque sails at noon. Coming?';
const WHO = '<div class="who"><i class="face">H</i>Heidi<small>now</small></div>';
const BAR = '<div class="app-bar"><i class="app-icon"></i>Example</div>';

const HEIDI = `
  <div class="app">
    ${BAR}
    <div class="app-page writing">
      <textarea maxlength="140" rows="3" aria-label="Heidi’s post" spellcheck="false">${POST}</textarea>
      <div class="app-foot"><span class="chip">Mentions Ivy</span><button type="button" class="app-button" data-do="post">Post</button></div>
    </div>
    <div class="app-page sent">
      ${WHO}
      <p class="said">${POST}</p>
      <p class="app-note">Posted</p>
    </div>
  </div>`;

const IVY = `
  <div class="wall"><div class="clock"><span class="day">Thursday 24 December</span><span class="time">10:00</span></div></div>
  <div class="app">
    ${BAR}
    <div class="app-page ask">
      <i class="bell"></i>
      <strong>Hear of mentions?</strong>
      <span>Also when the app is closed.</span>
      <button type="button" class="app-button" data-do="ask">Turn on</button>
    </div>
    <div class="app-page on">
      <div class="setting"><span>Notifications</span><i class="switch"></i></div>
      <div class="setting"><span>Mentions</span><i class="tick"></i></div>
      <p class="app-note" data-status></p>
    </div>
    <div class="app-page read">
      ${WHO}
      <p class="said">${POST}</p>
      <p class="app-note">From relay.example.com</p>
    </div>
  </div>
  <div class="dark"></div>
  <button type="button" class="alert" data-do="open"><i class="app-icon"></i><span><strong>Heidi mentioned you</strong><span class="said">${POST}</span></span><small>now</small></button>`;

const step = ({ title, text }: Step, i: number) => `
  <div data-says="${i}"${i ? ' hidden' : ''}><p class="sim-title"><span>${i + 1}</span>${title}</p>${each(text, (t, r) => `<p${only(r)}>${t}</p>`)}</div>`;

const dot = ({ title }: Step, i: number) => `<button type="button" data-go="${i}" title="${title}" aria-label="Step ${i + 1}: ${title}"${i ? '' : ' aria-current="step"'}></button>`;

const fact = (f: Fact) => `<li data-from="${f.from}"${only(f.route)}${f.dark ? ' class="dim"' : ''}>${f.text}</li>`;

const knows = ([id, { title, facts }]: [string, Station]) => `
  <div data-knows="${id}"${id === 'ivy' ? '' : ' hidden'}><p class="sim-knows-title">${span(title)}</p><ul>${facts.map(fact).join('')}</ul></div>`;

export const pushSim = () =>
  `<div class="sim" data-sim="push" data-way="phone" data-ivy="ask" data-heidi="writing" role="group" aria-label="A push, step by step">
  <div class="sim-top">
    <strong>A push, step by step</strong>
    <div class="sim-ways" role="group" aria-label="What Ivy uses"><button type="button" data-to="phone" aria-pressed="true">Phone app</button><button type="button" data-to="web" aria-pressed="false">Web app</button></div>
  </div>
  <div class="sim-stage">
    <svg class="sim-wires" aria-hidden="true"></svg>
    ${server('relay', 2)}${server('service', 1)}${server('apple', 3)}
    ${device('heidi', HEIDI)}${device('ivy', IVY)}
    <div class="packet" aria-hidden="true"><i></i><span></span></div>
  </div>
  <div class="sim-nav">
    <button type="button" class="sim-back" disabled>Back</button>
    <div class="sim-dots">${STEPS.map(dot).join('')}</div>
    <button type="button" class="sim-next">Next</button>
  </div>
  <div class="sim-says" aria-live="polite">${STEPS.map(step).join('')}</div>
  <div class="sim-knows">
    ${Object.entries(STATIONS).map(knows).join('')}
    <p class="sim-hint">Press a device or a server to see what it knows by now. The post is really signed, sealed, opened and checked, all on this page.</p>
  </div>
</div>`;
