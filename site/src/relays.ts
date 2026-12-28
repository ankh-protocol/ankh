// The relays that a browser new to the site uses, until its user says
// otherwise: none yet, as no relay is hosted for it. In dev, the one that
// `npm start` runs in relay/.

export const DEFAULT_RELAYS: string[] = import.meta.env.DEV ? ['http://127.0.0.1:8787'] : [];
