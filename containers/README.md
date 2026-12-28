# Container images over Ankh

`ankh-image` pushes and pulls [Container image](../kinds/container-image.md)s, whose
layers are on file servers. It needs no registry, and no program that runs containers.
Node 24, no build step.

## Installing it

```sh
cd ../ref && npm ci && cd ../containers && npm ci
npm link                     # puts ankh-image in the PATH
export ANKH_RELAYS=https://relay.example.com
```

| Variable | Option | Meaning | If absent |
| --- | --- | --- | --- |
| `ANKH_RELAYS` | `--relay` | Relays to look for people's [homes](../spec/11-homes.md) on | only those that a link or a name's file says |
| `ANKH_FILES` | `--files` | File servers to upload to, which become the image's mirrors | the user's own `files` |

A variable has several with spaces between, and an option is given several times.

To push takes a signer on a Unix socket
([13 §5.3](../spec/13-signers.md#53-unix-sockets)), which asks the user what to
allow. What it knows this program by is in `~/.local/share/ankh/containers.json`.

## Using it

Images go to and from it as folders in OCI's
[image layout](https://github.com/opencontainers/image-spec/blob/main/image-layout.md),
which Podman, Buildah and Skopeo read and write:

```sh
podman save --format oci-dir -o lantern localhost/lantern
ankh-image push lantern lantern:1.4.0 --source https://git.example/lantern

ankh-image pull ankh://heidi@heidi.example/lantern:1.4.0 lantern
podman pull oci:lantern:localhost/lantern:1.4.0
podman run localhost/lantern:1.4.0
```

A push prints the record's address, and the digest of what it names. A pull takes
that address too, or a link to it, or a name with the digest after it.

- **A pull is for this machine's processor**, on Linux, or for that of `--platform
  linux/arm64`. With `--all`, it gets every one, which is what to push again elsewhere.
- **Pull into the same folder again** to update it: layers that are there stay, and
  aren't fetched. It never removes any.

## How it works

- **A push** checks every file of the image, has each file server keep those it has,
  and sends the rest. A server that doesn't take the largest layer gets nothing. The
  record names those that have it all. If someone else pushed the tag in the meantime,
  it says so, and publishes nothing.
- **A pull** hashes layers as they're written, four at once, and puts each in its place
  only once it's right. If a mirror sends something else, it asks the next.
- **The last version seen** of each tag is noted in `~/.local/share/ankh/images.json`,
  so that no relay can take it back to one before it.
- What it has in common with [`git/`](../git/README.md), such as talking to relays, file
  servers and signers, is there.

It doesn't have images in spaces.

`npm test` runs it against the relay, the file server and a signer. It needs
`openssl`, but no Podman.
