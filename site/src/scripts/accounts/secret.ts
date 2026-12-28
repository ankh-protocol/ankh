// An account's secret, which it's kept as and logged in to with: a picture, the
// secret ankh (docs/secret-ankh.md), or the same as a code to copy.

import { button, el, type Sheet, sheet, type Step } from '../dialog';
import { copies, during, ref } from '../ref';
import { type Account, change } from './db';
import { enter } from './dialogs';
import { toFile, toPixels } from './picture';

/** A file's name, with the account's in it, so that whoever has some can tell which is which. */
const fileName = ({ name }: Account, { type }: Blob) =>
  `ankh-secret-${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'account'}.${type === 'image/jpeg' ? 'jpg' : 'svg'}`;

/** Whether this is an iPhone or iPad, which says it's a Mac: a download there goes to Files, where few look, and not to Photos. */
const isApplePhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Whether the picture can go to Photos: only from the share sheet, and only as a JPEG. */
const toPhotos = (file: File) => isApplePhone() && file.type === 'image/jpeg' && !!navigator.canShare?.({ files: [file] });

/** Shows an account's secret, to be saved. `next` follows, whether or not it was. */
export function secretStep(a: Account, secret: string, next: () => void, more: HTMLElement[] = []): Step {
  const frame = el('div', '', 'secret-ankh');
  frame.ariaBusy = 'true';
  let file: { picture: File; url: string } | undefined;
  let here = true;
  const how = el('p', 'A screenshot works too.', 'aside');
  const draw = async () => {
    const blob = await toFile(await ref('drawSecret', secret));
    if (!here) return;
    const picture = new File([blob], fileName(a, blob), { type: blob.type });
    file = { picture, url: URL.createObjectURL(picture) };
    if (toPhotos(picture)) how.textContent = 'Tap Save picture, then Save Image, to keep it in Photos. A screenshot works too.';
    save.disabled = false;
    const img = el('img');
    img.alt = 'Your secret ankh. The code says the same.';
    img.src = file.url;
    frame.replaceChildren(img);
    frame.ariaBusy = 'false';
  };

  const saved = button(
    'I’ve saved it',
    (b) =>
      during(b, 'Saving…', async () => {
        await change('accounts', a.identity, { saved: true });
        next();
      }),
    'quiet',
  );
  /** What to do next is the main button: to save it, and then to go on. */
  const kept = () => {
    save.classList.add('quiet');
    saved.classList.remove('quiet');
  };
  const save = button('Save picture', (b) =>
    during(b, 'Saving…', async () => {
      if (!file) return;
      if (toPhotos(file.picture)) {
        try {
          await navigator.share({ files: [file.picture] });
        } catch (e) {
          // They closed the share sheet, so it isn't saved.
          if ((e as Error).name === 'AbortError') return;
          throw new Error('The picture couldn’t be saved. Take a screenshot of it, or copy the code.');
        }
      } else {
        const link = el('a');
        link.href = file.url;
        link.download = file.picture.name;
        link.click();
      }
      kept();
    }),
  );
  // Until it's drawn: the share sheet opens only right after a tap.
  save.disabled = true;
  draw().catch(() => {
    frame.textContent = 'The picture couldn’t be drawn. Copy the code instead.';
    how.hidden = true;
  });
  const copy = button('Copy as a code', kept, 'quiet');
  copies(copy, () => secret);
  return {
    title: a.saved ? 'Your secret ankh' : 'Save your secret ankh',
    says: 'This picture is your account. It’s the only way back in if you lose this browser, and nobody can replace it. Never share it.',
    body: [frame, how],
    acts: a.saved ? [save, copy, button('Done', next, 'quiet'), ...more] : [save, copy, saved, button('Remind me later', next, 'quiet')],
    left: () => {
      here = false;
      // A download that has just begun still needs it.
      if (file) setTimeout(URL.revokeObjectURL, 10_000, file.url);
    },
  };
}

/** What's asked for a secret, and what's done with it. */
interface Wanted {
  title: string;
  says: string;
  go: string;
  going: string;
  take: (secret: string) => Promise<unknown>;
  back?: () => void;
}

/** Takes the picture, however it's given, or leads to the code. */
export function pictureStep(s: Sheet, wanted: Wanted): Step {
  const input = el('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.hidden = true;
  const drop = el('div', '', 'drop');
  drop.append(document.querySelector('.brand .ankh')!.cloneNode(true), el('p', 'Drop it here, or paste it'), input);
  const choose = button('Choose the picture', () => input.click());
  const take = (file: Blob | undefined) => {
    if (!file || choose.disabled) return;
    void during(choose, 'Reading it…', async () => {
      const secret = await ref('readSecret', await toPixels(file));
      choose.textContent = wanted.going;
      await wanted.take(secret);
    });
  };
  input.addEventListener('change', () => {
    take(input.files?.[0]);
    input.value = '';
  });
  const at = new AbortController();
  const on = <K extends 'dragover' | 'dragleave' | 'drop' | 'paste'>(type: K, f: (e: DocumentEventMap[K]) => void) => document.addEventListener(type, f, { signal: at.signal });
  on('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
  on('dragleave', (e) => e.relatedTarget === null && drop.classList.remove('over'));
  on('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    take(e.dataTransfer?.files[0]);
  });
  on('paste', (e) => take(e.clipboardData?.files[0]));
  const instead = el('p', 'Saved it as a code? ', 'aside');
  instead.append(button('Enter the code', () => s.show(codeStep(s, wanted)), 'plain'));
  return { title: wanted.title, says: wanted.says, body: [drop], acts: [choose, instead], focus: choose, back: wanted.back, left: () => at.abort() };
}

function codeStep(s: Sheet, wanted: Wanted): Step {
  const typed = el('textarea', '', 'line');
  typed.rows = 2;
  typed.spellcheck = false;
  typed.autocapitalize = 'off';
  typed.autocomplete = 'off';
  typed.placeholder = 'ankh-secret:…';
  typed.ariaLabel = 'Secret code';
  const go = button(wanted.go, (b) => during(b, wanted.going, () => wanted.take(typed.value)));
  enter(typed, go);
  return { title: 'Enter your secret code', says: 'It starts with ankh-secret, and says the same as your picture.', body: [typed], acts: [go], focus: typed, back: () => s.show(pictureStep(s, wanted)) };
}

function takeOff(a: Account, { show, close }: Sheet): void {
  const off = button(
    'Remove it from this browser',
    (b) =>
      during(b, 'Removing…', async () => {
        await change('accounts', a.identity, { secret: undefined });
        close();
      }),
    'danger',
  );
  const keep = button('Keep it', close, 'quiet');
  show({
    title: 'Remove your secret ankh?',
    says: 'You stay logged in, and whoever gets into this browser can’t take the account for good. The site can’t show it to you again, so be sure you’ve saved it.',
    acts: [off, keep],
    focus: keep,
  });
}

/** Shows the secret of an account that's here, or takes it if this browser hasn't got it. */
export function showSecret(a: Account): void {
  sheet((s) => {
    if (a.secret !== undefined) return secretStep(a, a.secret, s.close, a.saved ? [button('Remove it from this browser', () => takeOff(a, s), 'quiet')] : []);
    return pictureStep(s, {
      title: 'Add your secret ankh',
      says: 'It isn’t in this browser, and can’t be worked out from what is. If you saved it, you can add it here.',
      go: 'Add it',
      going: 'Checking it…',
      take: async (secret) => {
        await ref('keepSecret', a.identity, secret);
        s.close();
      },
    });
  });
}
