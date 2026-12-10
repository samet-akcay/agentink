# Markdown → PDF half: list themes, render one doc three ways.
#
#   npm run build && vhs docs/demo/themes.tape

Output docs/assets/themes-terminal.gif

Set Shell "bash"
Set FontSize 20
Set Width 1200
Set Height 720
Set Padding 28
Set Theme "GitHub Dark"
Set TypingSpeed 40ms
Set WindowBar Colorful

Hide
Type `export REPO="$PWD" AGENTINK_CONFIG_DIR="$(mktemp -d)" OUT="$(mktemp -d)"` Enter
Type `alias agentink="node $REPO/dist/cli.js"` Enter
Type `cp "$REPO/examples/theme-showcase.md" "$OUT/rfc.md" && cd "$OUT"` Enter
Type `export PS1='\[\e[34m\]~/code/api\[\e[0m\] \[\e[32m\]$\[\e[0m\] '` Enter
Type "clear" Enter
Show

Sleep 500ms
Type "agentink themes"
Sleep 300ms Enter
Sleep 3s

Type "clear" Enter
Type "agentink render rfc.md --theme spec -o rfc.pdf"
Sleep 300ms Enter
Sleep 2.5s
Type "agentink render rfc.md --theme editorial --device rm2 -o essay.pdf"
Sleep 300ms Enter
Sleep 2.5s
Type "cat rfc.md | agentink render - --theme minimal -o notes.pdf"
Sleep 300ms Enter
Sleep 3s
