# Terminal half of the send → markup → pull loop.
#
#   brew install vhs        # https://github.com/charmbracelet/vhs
#   npm run build
#   vhs docs/demo/roundtrip.tape
#
# Runs in a throwaway sandbox (AGENTINK_CONFIG_DIR + a temp "Dropbox"), so it never
# touches your real config or tablet. The "tablet" step is simulated off-camera by
# dropping in the real annotated Paper Pro page from docs/demo/fixtures/.

Output docs/assets/roundtrip-terminal.gif
Output docs/assets/roundtrip-terminal.mp4

Set Shell "bash"
Set FontSize 20
Set Width 1200
Set Height 640
Set Padding 28
Set Theme "GitHub Dark"
Set TypingSpeed 45ms
Set WindowBar Colorful

Hide
Type `export REPO="$PWD" AGENTINK_CONFIG_DIR="$(mktemp -d)" SANDBOX="$(mktemp -d)"` Enter
Type `alias agentink="node $REPO/dist/cli.js"` Enter
Type `mkdir -p "$SANDBOX/api" "$SANDBOX/Dropbox" && cp "$REPO/examples/demo-rate-limiter-rfc.md" "$SANDBOX/api/rfc.md"` Enter
Type `agentink config --transport local --local-dir "$SANDBOX/Dropbox" >/dev/null && cd "$SANDBOX/api"` Enter
Type `export PS1='\[\e[34m\]~/code/api\[\e[0m\] \[\e[32m\]$\[\e[0m\] '` Enter
Type "clear" Enter
Show

Sleep 600ms
Type `agentink send rfc.md --name "Rate Limiter RFC"`
Sleep 400ms Enter
Sleep 2.5s

Type "agentink list"
Sleep 300ms Enter
Sleep 1.5s

Type "# …mark it up on the tablet…"
Sleep 300ms Enter

# simulate the tablet syncing the marked-up page back
Hide
Type `cp "$REPO/docs/demo/fixtures/rate-limiter-rfc.annotated.pdf" "$SANDBOX/Dropbox/AgentInk/Rate Limiter RFC.pdf"` Enter
Show
Sleep 1s

Type "agentink pull --latest"
Sleep 300ms Enter
Sleep 3.5s
