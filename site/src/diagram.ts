// The Markdown pipeline's step for diagrams: a ```diagram block, which can be
// read as text wherever the Markdown is, drawn as boxes and arrows.
//
//   a ── label ──▶ b ──▶ c        A line goes from box to box; labels are optional.
//   └─── label ──▶ d ──▶ e        Lines under it that start with └ (or ├) also go from its first box.
//
//   a ──▶ b ─┐                    Lines that end in ┐ or ┘ meet,
//            ├──▶ c ──▶ d         and go on from where they do.
//   e ──▶ f ─┘
//
// The boxes are HTML, laid out by style.css: across, or down on a narrow screen.
//
// ```diagram push and ```diagram signer also have a moving picture (sim/), which
// takes the diagram's place where there are scripts.

import type { Element, Root } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { toString } from 'hast-util-to-string';
import { h } from 'hastscript';
import { SKIP, visit } from 'unist-util-visit';
import type { VFile } from 'vfile';
import { pushSim } from './sim/push';
import { signerSim } from './sim/signer';

/** The moving pictures, by what a block says after `diagram`. */
const SIMS: Record<string, () => string> = { push: pushSim, signer: signerSim };

/** An arrow to a box. */
interface Step {
  label?: string;
  to: string;
}

/** Boxes in a line; `from` is empty if the line goes on from others. */
interface Line {
  from: string;
  steps: Step[];
}

const ARROW = /\s*─+\s*(?:([^─▶]+?)\s*─+)?▶\s*/;

function line(text: string): Line {
  const [from, ...rest] = text.trim().split(ARROW);
  const steps: Step[] = [];
  for (let i = 0; i < rest.length; i += 2) steps.push({ label: rest[i], to: rest[i + 1]! });
  if (!steps.length || steps.some((s) => !s.to) || [from, ...steps.map((s) => s.to)].some((s) => /[─▶┌┐└┘├┤│]/.test(s!)))
    throw new Error(`not a line of a diagram: ${text}`);
  return { from: from!, steps };
}

const box = (name: string) => h('div', { className: ['box'] }, name);

const steps = (all: Step[]) =>
  all.flatMap(({ label, to }) => [h('div', { className: ['arrow'] }, label ? [h('div', label)] : []), box(to)]);

const say = ({ from, steps }: Line) => from + steps.map((s) => ` to ${s.to}${s.label ? ` (${s.label})` : ''}`).join(',');

export function diagram(source: string): Element {
  const lines = source.split('\n').filter((l) => l.trim());
  const figure = (label: string, children: Element[]) =>
    h('div', { className: ['diagram'], role: 'img', ariaLabel: label }, [h('div', { className: ['flow'] }, children)]);

  const ends = lines.filter((l) => /[┐┘]\s*$/.test(l)).map((l) => line(l.replace(/\s*─*[┐┘]\s*$/, '')));
  if (ends.length) {
    const on = lines.filter((l) => /^\s*├/.test(l)).map((l) => line(l.replace('├', '')));
    if (on.length !== 1 || ends.length + 1 !== lines.length || ends.some((l) => !l.from || l.steps.length !== ends[0]!.steps.length))
      throw new Error('lines that meet must be as long as each other, and go on as one');
    return figure(`${ends.map(say).join('; ')}; both${say(on[0]!)}`, [
      h('div', { className: ['join'], style: `--boxes: ${ends[0]!.steps.length + 1}` }, ends.map((l) => h('div', { className: ['flow'] }, [box(l.from), ...steps(l.steps), h('div', { className: ['arrow', 'headless'] })]))),
      ...steps(on[0]!.steps),
    ]);
  }

  const first = line(lines[0] ?? '');
  const others = lines.slice(1).map((l) => {
    if (!/^\s*[└├]/.test(l)) throw new Error(`doesn't start from a box: ${l}`);
    return line(l.replace(/[└├]/, ''));
  });
  if (!first.from) throw new Error('the first line must start with a box');
  const label = [first, ...others.map((l) => ({ ...l, from: first.from }))].map(say).join('; ');
  if (!others.length) return figure(label, [box(first.from), ...steps(first.steps)]);
  return figure(label, [
    box(first.from),
    h('div', { className: ['fork'] }, [first, ...others].map((l) => h('div', { className: ['flow'] }, steps(l.steps)))),
  ]);
}

/** Draws the blocks that are diagrams. Before highlighting, which knows no such language. */
export function rehypeDiagrams() {
  return (tree: Root, file: VFile) => {
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'pre' || !parent || index === undefined) return;
      const code = node.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
      if (!code || ![code.properties.className].flat().includes('language-diagram')) return;
      try {
        const drawn = diagram(toString(code));
        const name = code.properties.dataExample;
        const sim = SIMS[String(name)];
        if (!name) {
          parent.children[index] = drawn;
          return SKIP;
        }
        if (!sim) throw new Error(`no moving picture is called ${name}`);
        (drawn.properties.className as string[]).push('simulated');
        parent.children.splice(index, 1, drawn, ...(fromHtml(sim(), { fragment: true }).children as Element[]));
        return [SKIP, index + 2];
      } catch (e) {
        throw new Error(`${file.path}: in a diagram: ${(e as Error).message}`, { cause: e });
      }
    });
  };
}
