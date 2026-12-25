// In dev, runs the Markdown pipeline's own steps as they're written now. The
// config imports them once, and Node keeps what it imported, so without this a
// change to one would show only after the dev server starts again, and pages
// would have new styles on old HTML until then. content.config.ts renders the
// pages again when one of these files changes.

import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import type { Root } from 'hast';
import type { VFile } from 'vfile';

type Dev = Parameters<NonNullable<AstroIntegration['hooks']['astro:server:setup']>>[0]['server'];
type Step = (tree: Root, file: VFile) => unknown;

let dev: Dev | undefined;

export const livePipeline = (): AstroIntegration => ({
  name: 'ankh-live-pipeline',
  hooks: {
    'astro:server:setup': ({ server }) => {
      dev = server;
      // Vite forgets the old file too late for the pages rendered again on the same event.
      server.watcher.prependListener('change', (file) => server.environments.ssr.moduleGraph.onFileChange(file));
    },
  },
});

/** A plugin of src/<file>, as it is now in dev, and as it was imported in a build. */
export const live = (file: string, plugin: (options: { root: string }) => unknown) =>
  // Plugins are told apart by their functions, so each has one of its own.
  (options: { root: string }): Step =>
  async (tree, vfile) => {
    const now = dev ? ((await dev.ssrLoadModule(fileURLToPath(new URL(file, import.meta.url))))[plugin.name] as typeof plugin) : plugin;
    return (now(options) as Step)(tree, vfile);
  };
