# Git over Ankh

`git-remote-ankh` lets Git clone, fetch from and push to a
[Repository](../kinds/repository.md) on Ankh, whose commits are on file servers.
`git ankh` is for its issues and pull requests. Node 24, no build step, and Git
2.42 or later.

## Installing it

```sh
cd ../ref && npm ci && cd ../git && npm ci
npm link                     # puts git-remote-ankh and git-ankh in the PATH
git config --global --add ankh.relay https://relay.example.com
```

| Setting | Meaning | If absent |
| --- | --- | --- |
| `ankh.relay` | A relay to look for people's [homes](../spec/11-homes.md) on. There may be several | only those that a link or a name's file says |
| `ankh.files` | A file server to upload to. There may be several, and they become the repository's mirrors | those it has, or its author's `files` |

To push, or to write anything, takes a signer on a Unix socket
([13 §5.3](../spec/13-signers.md#53-unix-sockets)), which asks the user what to
allow. What it knows this program by is in `~/.local/share/ankh/git.json`.

## Using it

```sh
git clone ankh::ankh:did:key:u…/bafkrei…/lantern
git clone 'ankh::ankh:did:key:u…/bafkrei…/lantern?relay=https://relay.example.com' lantern
git clone ankh://heidi@heidi.example/lantern

git remote add origin ankh::ankh:did:key:u…/bafkrei…/lantern
git push -u origin main      # the first makes the repository

git ankh list                # what's open
git ankh issue "The light goes out" -m "When the window is small."
git ankh request "Draw it small" -m "Scales it down."
git ankh request --update h6w2rjx5bqk3n
git ankh fetch h6w2rjx5bqk3n # as refs/ankh/h6w2rjx5bqk3n
git ankh merged h6w2rjx5bqk3n
```

The repository's address has its author's identity, the kind `repository`, and the
name that its author chose. As a link, with a relay to find it on, anyone can clone it
whatever relays they know. Give the folder's name too then, as Git would take it from the
relay's URL. Only who has a key of that identity can push
([Who may push](../kinds/repository.md#who-may-push)).

## How it works

- **A fetch** gets the packs whose `tips` aren't here with all that they lead to,
  and checks each by its CID before Git reads it. Then it checks that nothing is
  missing.
- **A push** uploads a pack of what's new and a manifest, then publishes the state,
  naming the one it replaces. If someone else's came first, it starts again, unless
  that changed the same branch: then it's refused, even with `--force`.
- **Work** ([02 §7](../spec/02-records.md#7-proof-of-work)) is done once the signer has
  signed: the most that any home's `/info` says. If the first refuses the record for
  more, it gets more, without the signer. So does the key's own record.
- **The last state seen** is noted in `.git/ankh/`, so that no relay can take a
  clone back to one before it.
- It goes by names only until it has found an address, which it keeps in
  `.git/config`.

It doesn't have repositories in spaces
([Private repositories](../kinds/repository-state.md#private-repositories)), and
pushes from shallow clones are refused.

`npm test` runs Git with it, against the relay, the file server and a signer. It
takes some two minutes, and needs `openssl`.
