// Asks the user what an app elsewhere wants of their accounts (13 §4), on
// whatever page of the site they have open: in all its tabs, and the first
// answer counts. The worker of one tab does the rest (ops.ts).

import { ref } from '../ref';
import { all } from './db';
import type { Answer, Asking, AskMessage } from './ops';

const channel = new BroadcastChannel('ankh-asks');
const queue: Asking[] = [];
let shown: { id: string; dialog: HTMLDialogElement } | undefined;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.textContent = text;
  if (className) e.className = className;
  return e;
}

/** How long after it's shown a dialog takes no answer, in milliseconds, so that a click meant for the page isn't one. */
const GUARD_MS = 600;

const appName = ({ claims }: Asking) => claims.name ?? 'An app';

/** What a permission lets an app do, in words. */
function describe({ method, name, kind, space, info, slot, body }: Extract<Asking, { is: 'connect' }>['permissions'][number]): string {
  const what = name ? name.replaceAll('-', ' ') : `kind …${kind?.slice(-6)}`;
  if (method === 'derive') return info === undefined ? 'Get any secret of its own' : `Get its secret “${info}”`;
  if (method !== 'sign' && method !== 'decrypt') return method;
  const where = [
    ...(space === true ? ['in any space'] : space === undefined ? [] : [`in ${space}`]),
    ...(slot === undefined ? [] : [`at “${slot}”`]),
    ...(body && Object.keys(body).length > 0 ? [`with ${JSON.stringify(body)}`] : []),
  ].join(', ');
  return `${method === 'sign' ? 'Sign' : 'Decrypt'} records of ${what}${where && ` ${where}`}`;
}

function answerWith(ask: Asking, answer: Answer) {
  channel.postMessage({ answer, id: ask.id } satisfies AskMessage);
  drop(ask.id);
}

function drop(id: string) {
  const at = queue.findIndex((a) => a.id === id);
  if (at >= 0) queue.splice(at, 1);
  if (shown?.id !== id) return;
  shown.dialog.close();
  shown.dialog.remove();
  shown = undefined;
  next();
}

function next() {
  const ask = queue[0];
  if (shown || !ask) return;
  const dialog = el('dialog', '', 'ask');
  const title = el('h2', ask.is === 'connect' ? `${appName(ask)} wants to use an account` : `${appName(ask)} wants ${ask.account} to ${doing(ask)}`);
  title.id = 'ask-title';
  dialog.setAttribute('aria-labelledby', title.id);
  dialog.append(title);
  const acts = el('div', '', 'acts');
  const act = (text: string, answer: () => Answer, quiet = false) => {
    const b = el('button', text, quiet ? 'act quiet' : 'act');
    b.type = 'button';
    b.disabled = true;
    setTimeout(() => (b.disabled = false), GUARD_MS);
    b.addEventListener('click', () => answerWith(ask, answer()));
    acts.append(b);
  };

  if (ask.is === 'connect') {
    dialog.append(el('p', `${ask.claims.url ? `It says it’s at ${ask.claims.url}. ` : ''}Nothing proves what an app says it is, so go on only if you’ve just used its link, or it yours.`));
    if (ask.accounts.length === 0) {
      dialog.append(el('p', 'None of your accounts has its keys in this browser, so there’s none to use.'));
      act('Decline', () => 'no', true);
    } else {
      const label = el('label', 'As', 'field-name');
      const pick = el('select', '', 'line small');
      const current = localStorage.getItem('ankh-account');
      for (const a of ask.accounts) pick.append(new Option(a.name, a.identity, false, a.identity === current));
      label.append(pick);
      dialog.append(label);
      const boxes = ask.permissions.map((p) => {
        const row = el('label', '', 'tick');
        const box = el('input');
        box.type = 'checkbox';
        // What can delete isn't let go by without a thought.
        box.checked = !p.deletes;
        row.append(box, el('span', describe(p) + (p.deletes ? ', which can delete' : '')));
        return { box, row, p };
      });
      if (boxes.length > 0) dialog.append(el('p', 'Without asking you each time, let it:'), ...boxes.map((b) => b.row));
      act('Connect', () => ({ identity: pick.value, permissions: boxes.filter((b) => b.box.checked).map(({ p: { name: _, deletes: __, encrypted: ___, ...p } }) => p) }));
      act('Decline', () => 'no', true);
    }
  } else {
    const { question: q } = ask;
    if (q.deletes === 'everything') dialog.append(el('p', 'This deletes everything of an identity’s in a space, for good.', 'wrong'));
    else if (q.deletes > 0) dialog.append(el('p', `This deletes ${q.deletes === 1 ? 'a record' : `${q.deletes} records`}, for good.`, 'wrong'));
    const content = q.record?.body.content;
    if (typeof content === 'string') dialog.append(el('blockquote', content));
    else if (Object.keys(q.scope).length > 0) dialog.append(el('p', Object.entries(q.scope).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n'), 'scope'));
    if (q.info !== undefined) dialog.append(el('p', `Its name for it: ${q.info}`));
    if (q.record) {
      const { sig: _, ...unsigned } = q.record;
      const details = el('details');
      details.append(el('summary', 'The whole record'), el('pre', JSON.stringify(unsigned, null, 2)));
      dialog.append(details);
    }
    act(q.method === 'sign' ? 'Sign it' : 'Allow', () => 'once');
    if (ask.always && !(q.deletes === 'everything' || q.deletes > 0)) act(`Always allow ${ask.question.kinds.map((k) => k.replaceAll('-', ' ')).join(', ')}`, () => 'always', true);
    act('Decline', () => 'no', true);
  }
  dialog.append(acts);
  // Esc declines.
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    answerWith(ask, 'no');
  });
  document.body.append(dialog);
  shown = { id: ask.id, dialog };
  dialog.showModal();
}

function doing({ question: { method, kinds } }: Extract<Asking, { is: 'allow' }>): string {
  if (method === 'derive') return 'make it a secret';
  const what = kinds.map((k) => k.replaceAll('-', ' ')).join(', ');
  return `${method} a record: ${what}`;
}

channel.addEventListener('message', ({ data }: MessageEvent<AskMessage>) => {
  if ('ask' in data) {
    if (queue.some((a) => a.id === data.ask.id)) return;
    queue.push(data.ask);
    next();
  } else if ('done' in data) drop(data.done);
});
channel.postMessage({ pending: true } satisfies AskMessage);

// Whatever page is open answers the apps, if there are any.
void all('hosts').then((hosts) => (hosts.length > 0 ? ref('serve') : undefined)).catch(() => {});
