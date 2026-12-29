# Ankh push gateway

What an app's developer runs so that relays can push to its iPhone and
Android versions ([13 §5](../spec/13-push.md#5-gateways)). Relays see a Web
Push service; it passes what they send on to Apple and Google, and can't read
it. Node 24, no build step, no database.

Web apps don't need one: a browser gives them a target itself
([below](#web)). Nor do Android apps that use
[UnifiedPush](https://unifiedpush.org), whose endpoints are Web Push.

It's tested against stand-ins for Apple's and Google's servers, not yet
against the real ones ([to do](../docs/todo.md#try)).

## Running it

```sh
cd ../ref && npm ci && cd ../push && npm ci
node src/main.ts gateway.json
npm test && npm run check
```

```json
{
  "url": "https://push.example.com",
  "port": 8788,
  "apns": {
    "ios": { "keyFile": "AuthKey_ABC123.p8", "keyId": "ABC123", "teamId": "DEF456",
             "topic": "com.example.app", "title": "New notification" },
    "ios-dev": { "keyFile": "AuthKey_ABC123.p8", "keyId": "ABC123", "teamId": "DEF456",
                 "topic": "com.example.app", "server": "https://api.sandbox.push.apple.com" }
  },
  "fcm": {
    "android": { "accountFile": "service-account.json" }
  }
}
```

- The names under `apns` and `fcm` are yours: the app says which it is.
  Files are found from where `gateway.json` is.
- `ANKH_PUSH_SECRET`, or `secret`: at least 32 random characters. Each
  device's URL has its token in it, encrypted with this. If it changes, every
  URL stops working until its app is opened again.
- It listens on `port`, 8788 by default, of `host`, `127.0.0.1` by default.
- `server`, under `apns` or `fcm`, is where to push, if not the platform's usual
  server.
- Put it behind a proxy that has a certificate. Limit how often one address
  may call `/subscriptions`.

## Subscribing a device

1. The app makes a P-256 key pair and 16 random bytes (`p256dh` and `auth`),
   and another P-256 key pair (`vapid`)
   ([13 §2](../spec/13-push.md#2-targets)).
2. It gets its token from Apple or Google, and sends:

   ```http
   POST /subscriptions
   { "platform": "ios", "token": "<the token>", "key": "<vapid's public key, base64url>" }
   ```

   An Apple token is in hex.
3. `201 { "url": "https://push.example.com/push/…" }`. With the keys, that's
   the target it registers with relays
   ([13 §1.1](../spec/13-push.md#11-registering)).

It may do this as often as it likes with one token, and the URLs don't show it:
one target for the user's own registrations, and another on each relay for
their rooms ([Push notifications](../kinds/room.md#push-notifications)).

When the token changes, it does all of it again, and removes the old
registrations.

## Receiving pushes

All three open the body as [RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)
says, then do what [13 §4](../spec/13-push.md#4-what-an-app-does) does.
`ref/`'s `decryptPush` is one implementation.

### iOS

The notification is `{"aps": {…, "mutable-content": 1}, "push": "<the body, in base64url>"}`.

- A **notification service extension** opens `push` in `didReceive`, and sets
  the title and text. Keep the private key and `auth` in a keychain that the
  app and extension share, readable after the first unlock.
- It has about 30 seconds, enough to fetch a record it has only the `id` of.
  If it doesn't finish, iOS shows `title` from the configuration.
- It has to show something for each push, unless Apple grants the app the
  entitlement to filter notifications. So leave out by the queries what isn't
  wanted.

### Android

The message is data alone, `{"push": "<the body, in base64url>"}`, of high
priority, so `onMessageReceived` is called with the app closed too. Open it
there, and post a notification each time: Google lowers the priority of apps
that don't.

### Web

No gateway: the target is what the browser gives.

```js
const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const s = await registration.pushManager.subscribe({
  userVisibleOnly: true,
  applicationServerKey: await crypto.subtle.exportKey('raw', vapid.publicKey),
});
const { endpoint, keys } = s.toJSON();
const { d } = await crypto.subtle.exportKey('jwk', vapid.privateKey);
const target = { url: endpoint, p256dh: keys.p256dh, auth: keys.auth, vapid: d };
```

A second target takes a service worker registered with another `scope`.

The browser opens pushes itself: in the service worker's `push` event,
`event.data.json()` is the message
([13 §3.3](../spec/13-push.md#33-the-message)). Show a notification every
time. On iPhones and iPads, only web apps added to the Home Screen can
subscribe.
