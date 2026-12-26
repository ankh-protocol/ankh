// The simulation of a signer (spec/12-signers.md), in place of its diagram where
// there are scripts: an app, a signer and a relay, and what goes between them.
// It plays by itself. This is all it says and shows; scripts/signer.ts moves it.

const VIAS = {
  browser: { name: 'Browser', signer: 'Browser extension', app: 'Web page', wire: 'function call', by: 'a call of <code>window.ankh.signer</code>', back: 'what that call gives' },
  unix: { name: 'Unix socket', signer: 'Program', app: 'Desktop app', wire: 'socket', by: 'a line on a socket', back: 'a line on the same socket' },
  android: { name: 'Android', signer: 'Signer app', app: 'Phone app', wire: 'intent', by: 'an intent from one app to the other', back: 'the intent’s result' },
  remote: { name: 'Remote', signer: 'On her phone', app: 'On her laptop', wire: 'by a relay, encrypted', by: 'an encrypted record on a relay', back: 'another encrypted record' },
};
type Via = keyof typeof VIAS;
const ids = Object.keys(VIAS) as Via[];

const POST = 'Hello, Ankh!';
const ME = '"did:key:uoCQVf6g…tppw"';
const RECORD = `"kind": "&lt;post&gt;", "body": { "content": "${POST}" }, …`;

const WAYS = { by: 'App to signer', back: 'Signer to app', http: 'App to relay' };

interface Step {
  title: string;
  text: string;
  /** What's sent: to the signer, back from it, or to the relay. */
  sent: { way: keyof typeof WAYS; json: string }[];
}

const STEPS: Step[] = [
  {
    title: 'The app connects',
    text: 'It asks for an identity, and Heidi picks hers. This happens once.',
    sent: [
      { way: 'by', json: '{ "method": "connect", "params": { … } }' },
      { way: 'back', json: `{ "result": { <mark>"identity": ${ME}</mark>, … } }` },
    ],
  },
  {
    title: 'It asks for a signature',
    text: 'Heidi writes a post. The app sends it to the signer, unsigned.',
    sent: [{ way: 'by', json: `{ "method": "sign", "params": {\n    "identity": ${ME},\n    "record": { ${RECORD} },\n    "definitions": [ … ] } }` }],
  },
  {
    title: 'Heidi allows it',
    text: 'The signer shows her what it would sign. If she has chosen to always allow this, it doesn’t ask.',
    sent: [],
  },
  {
    title: 'The signed post comes back',
    text: 'The signer has added what makes it hers. Her key never left it.',
    sent: [{ way: 'back', json: `{ "result": { ${RECORD},\n    <mark>"author": ${ME}, "id": "bafkreiaaab7…q4",\n    "sig": "…666 bytes…"</mark> } }` }],
  },
  {
    title: 'The app publishes it',
    text: 'The signer’s part is over. The app sends the post to relays itself.',
    sent: [{ way: 'http', json: `POST /records\n{ "record": { ${RECORD} },\n  "definitions": [ … ] }` }],
  },
];

const each = (make: (v: (typeof VIAS)[Via]) => string) => ids.map((id) => `<span data-only="${id}">${make(VIAS[id])}</span>`).join('');
const KEY = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7.5" cy="12" r="4.5"/><path d="M12 12h10M18 12v4M21.5 12v3"/></svg>';

const SIGNER = `
  <div class="asks-at" data-at="signer">
    <div class="asks-window">
      <div class="asks-bar">Signer</div>
      <div class="asks-page" data-page="idle"><p class="asks-note">Waiting for apps</p></div>
      <div class="asks-page" data-page="pick">
        <strong>Connect to Example as</strong>
        <span class="asks-pick" data-tap="pick"><i class="face">H</i>Heidi</span>
        <span class="asks-pick"><i class="face">B</i>Heidi’s band</span>
      </div>
      <div class="asks-page" data-page="ask">
        <strong>Let Example post this?</strong>
        <q>${POST}</q>
        <div class="asks-buttons"><span>No</span><span class="yes" data-tap="allow">Allow</span></div>
      </div>
      <div class="asks-page" data-page="allowed"><p class="asks-done">Allowed</p></div>
      <div class="asks-key">${KEY}Heidi’s key</div>
    </div>
    <p class="asks-name">${each((v) => v.signer)}</p>
  </div>`;

const APP = `
  <div class="asks-at" data-at="app">
    <div class="asks-window">
      <div class="asks-bar"><i class="app-icon"></i>Example</div>
      <div class="asks-page" data-page="out"><p class="asks-note">Who are you?</p><div class="asks-buttons"><span class="yes" data-tap="connect">Connect</span></div></div>
      <div class="asks-page" data-page="in"><p class="asks-who"><i class="face">H</i>Heidi</p><p class="asks-note">Connected</p></div>
      <div class="asks-page" data-page="write"><p class="asks-who"><i class="face">H</i>Heidi</p><q>${POST}</q><div class="asks-buttons"><span class="yes" data-tap="post">Post</span></div></div>
      <div class="asks-page" data-page="wait"><p class="asks-who"><i class="face">H</i>Heidi</p><q>${POST}</q><p class="asks-note">Not signed yet</p></div>
      <div class="asks-page" data-page="signed"><p class="asks-who"><i class="face">H</i>Heidi</p><q>${POST}</q><p class="asks-done">Signed</p></div>
      <div class="asks-page" data-page="posted"><p class="asks-who"><i class="face">H</i>Heidi</p><q>${POST}</q><p class="asks-done">Posted</p></div>
    </div>
    <p class="asks-name">${each((v) => v.app)}</p>
  </div>`;

const RELAY = `
  <div class="asks-at" data-at="relay">
    <div class="rack" data-units="2"><div class="unit front"><span class="lcd">ready</span><i class="led"></i></div>${'<div class="unit"><i class="vents"></i><i class="led"></i></div>'.repeat(2)}</div>
    <p class="asks-name">Relay</p>
  </div>`;

const wire = (id: string, label: string) => `<div class="asks-wire" data-wire="${id}"><i class="asks-note-paper"></i><span class="asks-label">${label}</span></div>`;

const step = ({ title, text }: Step, i: number) => `<div data-says="${i}"${i ? ' hidden' : ''}><p class="sim-title"><span>${i + 1}</span>${title}</p><p>${text}</p></div>`;
const dot = ({ title }: Step, i: number) => `<button type="button" data-go="${i}" title="${title}" aria-label="Step ${i + 1}: ${title}"${i ? '' : ' aria-current="step"'}></button>`;
const sent = ({ sent }: Step, i: number) =>
  `<div data-sent="${i}"${i ? ' hidden' : ''}>${
    sent.map(({ way, json }) => `<p class="asks-way">${WAYS[way]}<span>, ${way === 'http' ? 'by HTTP' : each((v) => v[way])}</span></p><div class="asks-json">${json}</div>`).join('') || '<p class="asks-way">Nothing is sent<span>. The app waits for as long as she takes.</span></p>'
  }</div>`;

export const signerSim = () =>
  `<div class="sim asks" data-sim="signer" data-via="browser" data-signer="idle" data-app="out" role="group" aria-label="How an app has a post signed, step by step">
  <div class="sim-top">
    <strong>How an app signs</strong>
    <div class="sim-ways" role="group" aria-label="What’s between the app and the signer">${ids.map((id, i) => `<button type="button" data-to="${id}" aria-pressed="${!i}">${VIAS[id].name}</button>`).join('')}</div>
  </div>
  <div class="asks-stage" aria-hidden="true">
    ${SIGNER}${wire('signer', each((v) => v.wire))}${APP}${wire('relay', 'HTTP')}${RELAY}
  </div>
  <div class="sim-nav">
    <button type="button" class="sim-next asks-play">Pause</button>
    <div class="sim-dots">${STEPS.map(dot).join('')}</div>
    <button type="button" class="sim-back asks-next">Next</button>
  </div>
  <div class="sim-says">${STEPS.map(step).join('')}</div>
  <div class="asks-sent">${STEPS.map(sent).join('')}<p class="asks-hint">Choose another way to reach the signer, above: the messages stay the same.</p></div>
</div>`;
