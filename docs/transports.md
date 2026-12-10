# Transports

A transport is how packets reach your device and how annotated pages come back. Set a default with `agentink config --transport <kind>`, or override it for one call with `--transport`.

## `cloud`: reMarkable Cloud (wireless)

```bash
agentink login <8-char-code>    # code from https://my.remarkable.com/device/desktop/connect
agentink config --transport cloud
agentink status                 # verify
```

- Syncs through reMarkable Cloud (`rmapi-js`). On `pull`, AgentInk parses the v6 `.rm` ink scenes and text highlights and composites them onto the original PDF (`pdf-lib`).
- Only this transport supports send-back: `send --wait` and `agentink watch` pull automatically when you tag a document or page `agent` (the default), or star ★ it with `--on star` / `agentink config --trigger star`.
- The token is stored in the macOS Keychain, or `~/.config/agentink/token` (`0600`) on Linux/Windows. `AGENTINK_TOKEN` overrides it.

## `usb`: direct over USB-C (offline)

1. On the tablet: **Settings → Storage → USB web interface** → on.
2. Plug in and run:

```bash
agentink config --transport usb       # default host http://10.11.99.1  (--usb-host to change)
```

Nothing leaves your machine.

## `local`: any synced folder

```bash
agentink config --transport local --local-dir ~/Dropbox
```

Packets go to `<local-dir>/AgentInk/`. Use this for an iPad, Boox or Supernote that syncs a folder, or print the PDF, mark it up, and scan it back. `pull` picks up whatever PDF is in that folder, so an app that saves annotations into the PDF just works.

## Scoping

Every transport is limited to one folder (`/AgentInk` by default, `--folder` / `config --folder` to change). The root `/` is refused, so neither you nor an agent can list or touch your other notebooks through AgentInk.

## Config location

`~/.config/agentink/`, or `AGENTINK_CONFIG_DIR` (handy for scripts and demos; see `docs/demo/*.tape`).
