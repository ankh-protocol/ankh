// The relays that a browser new to the site uses, until its user says
// otherwise. To try one that `npm start` runs in relay/, put its address under
// Your relays, on any tool that uses them.

export const DEFAULT_RELAYS: string[] = ['https://relay.ditto.pub/'];

/** Relays that are gone, which a browser may still have among its user's. They're left out. */
export const GONE_RELAYS: string[] = ['https://ankh.soapbox.dev/'];
