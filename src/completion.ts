import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getCachedDocumentNames } from "./core/cache.js";
import { DEVICES } from "./devices.js";
import { THEME_IDS } from "./renderer/themes.js";

export type ShellKind = "zsh" | "bash" | "fish";

export const COMPLETION_SHELLS: readonly ShellKind[] = ["zsh", "bash", "fish"];
const DEVICE_LIST = Object.keys(DEVICES);
const THEME_LIST = [...THEME_IDS];
const TRANSPORT_LIST = ["cloud", "usb", "local"];
const LAYOUT_LIST = ["cornell", "clean"];
const CONFIG_LAYOUT_LIST = ["auto", ...LAYOUT_LIST];
const FONT_LIST = ["serif", "sans", "mono"];
const CONFIG_FONT_LIST = ["auto", ...FONT_LIST];
const MARGIN_LIST = ["compact", "normal", "wide"];
const CONFIG_MARGIN_LIST = ["auto", ...MARGIN_LIST];
const COLOR_MODE_LIST = ["auto", "color", "mono"];
const SETUP_TARGETS = ["pi", "claude", "codex", "opencode", "agents", "all"];

export function handleHiddenCompletion(context: string): string[] {
  switch (context) {
    case "docs":
      return getCachedDocumentNames();
    case "devices":
      return DEVICE_LIST;
    case "themes":
      return THEME_LIST;
    case "transports":
      return TRANSPORT_LIST;
    case "layouts":
      return LAYOUT_LIST;
    case "fonts":
      return FONT_LIST;
    case "margins":
      return MARGIN_LIST;
    case "color-modes":
      return COLOR_MODE_LIST;
    case "targets":
      return SETUP_TARGETS;
    case "shells":
      return [...COMPLETION_SHELLS];
    default:
      return [];
  }
}

export function generateZshCompletion(): string {
  const devices = DEVICE_LIST.join(" ");
  const themes = THEME_LIST.join(" ");
  const transports = TRANSPORT_LIST.join(" ");
  const layouts = LAYOUT_LIST.join(" ");
  const configLayouts = CONFIG_LAYOUT_LIST.join(" ");
  const fonts = FONT_LIST.join(" ");
  const configFonts = CONFIG_FONT_LIST.join(" ");
  const margins = MARGIN_LIST.join(" ");
  const configMargins = CONFIG_MARGIN_LIST.join(" ");
  const colorModes = COLOR_MODE_LIST.join(" ");
  const targets = SETUP_TARGETS.join(" ");
  const shells = COMPLETION_SHELLS.join(" ");

  return `#compdef agentink

_agentink_docs() {
  local -a docs
  docs=("\${(@f)$(agentink __complete docs 2>/dev/null)}")
  if (( \${#docs[@]} )); then
    compadd -a docs
  fi
}

_agentink() {
  local -a commands
  commands=(
    'render:Render Markdown to an e-ink PDF locally'
    'pdf:Alias for render'
    'send:Render Markdown or push a PDF to your tablet'
    'pull:Pull an annotated packet back and export ink + PNGs'
    'watch:Watch /AgentInk for "agent" tag or Star (★) triggers and auto-pull'
    'list:List review packets inside the scoped folder'
    'ls:Alias for list'
    'themes:List built-in PDF styling themes'
    'devices:List supported device profiles'
    'login:Pair with reMarkable Cloud'
    'status:Check configuration, Chrome, poppler, and device connectivity'
    'doctor:Alias for status'
    'config:View or update default settings'
    'setup:Install the AgentInk SKILL.md for coding agents'
    'completion:Generate shell completion script (zsh, bash, fish)'
    'mcp:Start optional stdio MCP server'
  )

  local curcontext="$curcontext" state line
  typeset -A opt_args

  _arguments -C \\
    '(-V --version)'{-V,--version}'[Output version number]' \\
    '(-h --help)'{-h,--help}'[Display help]' \\
    '1:command:->cmd' \\
    '*::arg:->args' && return 0

  case "$state" in
    cmd)
      _describe -t commands 'agentink command' commands
      ;;
    args)
      case "$line[1]" in
        render|pdf)
          _arguments \\
            '(-o --out)'{-o,--out}'[Output PDF path]:file:_files' \\
            '--title[Override document title]:title:' \\
            '--theme[Styling theme]:theme:(${themes})' \\
            '--device[Target device profile]:device:(${devices})' \\
            '--layout[Page layout]:layout:(${layouts})' \\
            '--font[Body font family]:font:(${fonts})' \\
            '--font-size[Base font size in pt]:pt:' \\
            '--margin[Page margin size]:margin:(${margins})' \\
            '--color-mode[Color palette mode]:mode:(${colorModes})' \\
            '--color[Force color palette]' \\
            '--mono[Force monochrome palette]' \\
            '--header[Show document header banner]' \\
            '--no-header[Hide document header banner]' \\
            '--section-numbers[Number §1, §2 sections]' \\
            '--no-section-numbers[Disable § section numbers]' \\
            '--page-numbers[Show footer page numbers]' \\
            '--no-page-numbers[Hide footer page numbers]' \\
            '--sketch-page[Append trailing dotted sketch page]' \\
            '--no-sketch-page[Omit trailing dotted sketch page]' \\
            '--css[Custom CSS stylesheet]:css:_files -g "*.css"' \\
            '--open[Open rendered PDF in system viewer]' \\
            '--png-dir[Rasterize preview PNGs into directory]:dir:_files -/' \\
            '--dpi[PNG preview DPI]:dpi:' \\
            '--json[Output JSON]' \\
            '(-h --help)'{-h,--help}'[Display help]' \\
            '1:markdown file:_files -g "*.(md|markdown)"'
          ;;
        send)
          _arguments \\
            '--name[Document name shown on tablet]:name:' \\
            '--title[Override document title]:title:' \\
            '--theme[Styling theme]:theme:(${themes})' \\
            '--device[Target device profile]:device:(${devices})' \\
            '--layout[Page layout]:layout:(${layouts})' \\
            '--font[Body font family]:font:(${fonts})' \\
            '--font-size[Base font size in pt]:pt:' \\
            '--margin[Page margin size]:margin:(${margins})' \\
            '--color-mode[Color palette mode]:mode:(${colorModes})' \\
            '--color[Force color palette]' \\
            '--mono[Force monochrome palette]' \\
            '--header[Show document header banner]' \\
            '--no-header[Hide document header banner]' \\
            '--section-numbers[Number §1, §2 sections]' \\
            '--no-section-numbers[Disable § section numbers]' \\
            '--page-numbers[Show footer page numbers]' \\
            '--no-page-numbers[Hide footer page numbers]' \\
            '--sketch-page[Append trailing dotted sketch page]' \\
            '--no-sketch-page[Omit trailing dotted sketch page]' \\
            '--css[Custom CSS stylesheet]:css:_files -g "*.css"' \\
            '--folder[Override scoped folder]:folder:' \\
            '--transport[Transport]:transport:(${transports})' \\
            '--local-dir[Override local sync folder]:dir:_files -/' \\
            '--usb-host[Override USB web interface URL]:url:' \\
            '--replace[Replace existing document with same name]' \\
            '--save-pdf[Save a local copy of rendered PDF]:file:_files' \\
            '--dry-run[Render and validate without uploading]' \\
            '--wait[Wait for tablet send-back trigger and auto-pull]' \\
            '--on[Send-back trigger]:trigger:(tag\\:agent tag\\:ready tag\\:send-back star)' \\
            '--wait-out[Output directory for --wait]:dir:_files -/' \\
            '--timeout[Wait timeout in seconds]:seconds:' \\
            '--archive-folder[Move document to scoped folder after pulling]:folder:' \\
            '--no-ack[Keep star/tag after pulling]' \\
            '--open[Open pulled annotated PDF when --wait completes]' \\
            '--notify[Show desktop notification when --wait receives feedback]' \\
            '--dpi[PNG rasterization DPI when --wait pulls]:dpi:' \\
            '--no-png[Skip PNG rasterization when --wait pulls]' \\
            '--json[Output JSON]' \\
            '(-h --help)'{-h,--help}'[Display help]' \\
            '1:input file:_files -g "*.(md|markdown|pdf)"'
          ;;
        watch)
          _arguments \\
            '--on[Send-back trigger]:trigger:(tag\\:agent tag\\:ready tag\\:send-back star)' \\
            '(-o --out)'{-o,--out}'[Base output directory]:dir:_files -/' \\
            '--folder[Override scoped folder]:folder:' \\
            '--archive-folder[Move pulled documents into scoped folder]:folder:' \\
            '--no-ack[Keep star/tag intact after pulling]' \\
            '--once[Pull all currently triggered documents once and exit]' \\
            '--timeout[Stop watching after N seconds]:seconds:' \\
            '--poll-interval[Fallback catch-up poll interval in seconds]:seconds:' \\
            '--dpi[PNG rasterization DPI]:dpi:' \\
            '--no-png[Skip PNG rasterization]' \\
            '--open[Open each pulled annotated PDF]' \\
            '--notify[Show desktop notification on each pull]' \\
            '--exec[Shell command to run on each pull]:command:' \\
            '--json[Emit one JSON object per pull (NDJSON)]' \\
            '(-h --help)'{-h,--help}'[Display help]'
          ;;
        pull)
          _arguments \\
            '--latest[Pull most recently modified document]' \\
            '(-o --out)'{-o,--out}'[Output directory]:dir:_files -/' \\
            '--open[Open pulled annotated PDF in system viewer]' \\
            '--folder[Override scoped folder]:folder:' \\
            '--transport[Transport]:transport:(${transports})' \\
            '--local-dir[Override local sync folder]:dir:_files -/' \\
            '--usb-host[Override USB web interface URL]:url:' \\
            '--dpi[PNG rasterization DPI]:dpi:' \\
            '--no-png[Skip PNG rasterization]' \\
            '--json[Output JSON]' \\
            '(-h --help)'{-h,--help}'[Display help]' \\
            '1:document:_agentink_docs'
          ;;
        list|ls)
          _arguments \\
            '--folder[Override scoped folder]:folder:' \\
            '--transport[Transport]:transport:(${transports})' \\
            '--local-dir[Override local sync folder]:dir:_files -/' \\
            '--usb-host[Override USB web interface URL]:url:' \\
            '--json[Output JSON]' \\
            '(-h --help)'{-h,--help}'[Display help]'
          ;;
        config)
          _arguments \\
            '--theme[Default theme]:theme:(${themes})' \\
            '--device[Default device]:device:(${devices})' \\
            '--layout[Default layout]:layout:(${configLayouts})' \\
            '--font[Default font]:font:(${configFonts})' \\
            '--font-size[Default font size in pt or auto]:pt:' \\
            '--margin[Default margin]:margin:(${configMargins})' \\
            '--color-mode[Default color mode]:mode:(${colorModes})' \\
            '--sketch-page[Default sketch page]:setting:(auto true false)' \\
            '--folder[Scoped folder]:folder:' \\
            '--trigger[Default watch/wait trigger]:trigger:(tag\\:agent tag\\:ready star)' \\
            '--transport[Default transport]:transport:(${transports})' \\
            '--local-dir[Local folder base directory]:dir:_files -/' \\
            '--usb-host[USB web interface URL]:url:' \\
            '--reset[Reset configuration to defaults]' \\
            '(-h --help)'{-h,--help}'[Display help]'
          ;;
        status|doctor)
          _arguments \\
            '--usb-host[Override USB web interface host]:url:' \\
            '--json[Output JSON]' \\
            '(-h --help)'{-h,--help}'[Display help]'
          ;;
        themes|devices)
          _arguments \\
            '--json[Output JSON]' \\
            '(-h --help)'{-h,--help}'[Display help]'
          ;;
        setup)
          _arguments \\
            '--project[Install skill inside project directory]::dir:_files -/' \\
            '--mcp[Also print optional MCP server configuration snippet]' \\
            '--local-dev[Use local checkout path in MCP snippet]' \\
            '--dry-run[Show what would be written without creating files]' \\
            '--json[Output JSON]' \\
            '(-h --help)'{-h,--help}'[Display help]' \\
            '1:target:(${targets})'
          ;;
        completion)
          _arguments \\
            '--install[Write completion file to standard user directory]' \\
            '(-h --help)'{-h,--help}'[Display help]' \\
            '1:shell:(${shells})'
          ;;
        login)
          _arguments \\
            '(-h --help)'{-h,--help}'[Display help]' \\
            '1:pairing code:'
          ;;
      esac
      ;;
  esac
}

if [ "\$funcstack[1]" = "_agentink" ]; then
  _agentink "\$@"
else
  compdef _agentink agentink
fi
`;
}

export function generateBashCompletion(): string {
  const topCmds =
    "render pdf send pull watch list ls themes devices login status doctor config setup completion mcp help";
  const devices = DEVICE_LIST.join(" ");
  const themes = THEME_LIST.join(" ");
  const transports = TRANSPORT_LIST.join(" ");
  const layouts = LAYOUT_LIST.join(" ");
  const configLayouts = CONFIG_LAYOUT_LIST.join(" ");
  const fonts = FONT_LIST.join(" ");
  const configFonts = CONFIG_FONT_LIST.join(" ");
  const margins = MARGIN_LIST.join(" ");
  const configMargins = CONFIG_MARGIN_LIST.join(" ");
  const colorModes = COLOR_MODE_LIST.join(" ");
  const targets = SETUP_TARGETS.join(" ");
  const shells = COMPLETION_SHELLS.join(" ");

  return `# bash completion for agentink

_agentink_completions() {
  local cur prev cmd
  COMPREPLY=()
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev="\${COMP_WORDS[COMP_CWORD-1]}"

  if [[ \${COMP_CWORD} -eq 1 ]]; then
    if [[ "$cur" == -* ]]; then
      COMPREPLY=( $(compgen -W "-V --version -h --help" -- "$cur") )
    else
      COMPREPLY=( $(compgen -W "${topCmds}" -- "$cur") )
    fi
    return 0
  fi

  cmd="\${COMP_WORDS[1]}"

  case "$prev" in
    --theme) COMPREPLY=( $(compgen -W "${themes}" -- "$cur") ); return 0 ;;
    --device) COMPREPLY=( $(compgen -W "${devices}" -- "$cur") ); return 0 ;;
    --transport) COMPREPLY=( $(compgen -W "${transports}" -- "$cur") ); return 0 ;;
    --color-mode) COMPREPLY=( $(compgen -W "${colorModes}" -- "$cur") ); return 0 ;;
    --layout)
      if [[ "$cmd" == "config" ]]; then
        COMPREPLY=( $(compgen -W "${configLayouts}" -- "$cur") )
      else
        COMPREPLY=( $(compgen -W "${layouts}" -- "$cur") )
      fi
      return 0
      ;;
    --font)
      if [[ "$cmd" == "config" ]]; then
        COMPREPLY=( $(compgen -W "${configFonts}" -- "$cur") )
      else
        COMPREPLY=( $(compgen -W "${fonts}" -- "$cur") )
      fi
      return 0
      ;;
    --margin)
      if [[ "$cmd" == "config" ]]; then
        COMPREPLY=( $(compgen -W "${configMargins}" -- "$cur") )
      else
        COMPREPLY=( $(compgen -W "${margins}" -- "$cur") )
      fi
      return 0
      ;;
    --sketch-page)
      if [[ "$cmd" == "config" ]]; then
        COMPREPLY=( $(compgen -W "auto true false" -- "$cur") )
        return 0
      fi
      ;;
    --css|-o|--out|--save-pdf)
      COMPREPLY=( $(compgen -f -- "$cur") )
      return 0
      ;;
    --png-dir|--local-dir|--project|--wait-out)
      COMPREPLY=( $(compgen -d -- "$cur") )
      return 0
      ;;
    --on|--trigger)
      COMPREPLY=( $(compgen -W "tag:agent tag:ready tag:send-back star" -- "$cur") )
      return 0
      ;;
  esac

  if [[ "$cur" == -* ]]; then
    case "$cmd" in
      render|pdf)
        COMPREPLY=( $(compgen -W "-o --out --title --theme --device --layout --font --font-size --margin --color-mode --color --mono --header --no-header --section-numbers --no-section-numbers --page-numbers --no-page-numbers --sketch-page --no-sketch-page --css --open --png-dir --dpi --json -h --help" -- "$cur") )
        ;;
      send)
        COMPREPLY=( $(compgen -W "--name --title --theme --device --layout --font --font-size --margin --color-mode --color --mono --header --no-header --section-numbers --no-section-numbers --page-numbers --no-page-numbers --sketch-page --no-sketch-page --css --folder --transport --local-dir --usb-host --replace --save-pdf --dry-run --wait --on --wait-out --timeout --archive-folder --no-ack --open --notify --dpi --no-png --json -h --help" -- "$cur") )
        ;;
      watch)
        COMPREPLY=( $(compgen -W "--on -o --out --folder --archive-folder --no-ack --once --timeout --poll-interval --dpi --no-png --open --notify --exec --json -h --help" -- "$cur") )
        ;;
      pull)
        COMPREPLY=( $(compgen -W "--latest -o --out --open --folder --transport --local-dir --usb-host --dpi --no-png --json -h --help" -- "$cur") )
        ;;
      list|ls)
        COMPREPLY=( $(compgen -W "--folder --transport --local-dir --usb-host --json -h --help" -- "$cur") )
        ;;
      config)
        COMPREPLY=( $(compgen -W "--theme --device --layout --font --font-size --margin --color-mode --sketch-page --folder --trigger --transport --local-dir --usb-host --reset -h --help" -- "$cur") )
        ;;
      status|doctor)
        COMPREPLY=( $(compgen -W "--usb-host --json -h --help" -- "$cur") )
        ;;
      themes|devices)
        COMPREPLY=( $(compgen -W "--json -h --help" -- "$cur") )
        ;;
      setup)
        COMPREPLY=( $(compgen -W "--project --mcp --local-dev --dry-run --json -h --help" -- "$cur") )
        ;;
      completion)
        COMPREPLY=( $(compgen -W "--install -h --help" -- "$cur") )
        ;;
    esac
    return 0
  fi

  case "$cmd" in
    render|pdf|send)
      COMPREPLY=( $(compgen -f -- "$cur") )
      ;;
    pull)
      local docs
      docs="$(agentink __complete docs 2>/dev/null)"
      local IFS=$'\\n'
      COMPREPLY=( $(compgen -W "$docs" -- "$cur") )
      ;;
    setup)
      COMPREPLY=( $(compgen -W "${targets}" -- "$cur") )
      ;;
    completion)
      COMPREPLY=( $(compgen -W "${shells}" -- "$cur") )
      ;;
  esac
}

complete -F _agentink_completions agentink
`;
}

export function generateFishCompletion(): string {
  const subcmds =
    "render pdf send pull watch list ls themes devices login status doctor config setup completion mcp help";

  return `# fish completion for agentink

complete -c agentink -f

# Top-level commands
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a render -d "Render Markdown to an e-ink PDF locally"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a pdf -d "Alias for render"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a send -d "Render Markdown or push PDF to tablet"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a pull -d "Pull annotated packet back and export ink + PNGs"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a watch -d "Watch /AgentInk for agent tag or Star (★) triggers and auto-pull"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a list -d "List review packets in scoped folder"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a ls -d "Alias for list"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a themes -d "List built-in PDF styling themes"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a devices -d "List supported device profiles"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a login -d "Pair with reMarkable Cloud"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a status -d "Check config, Chrome, poppler, and connectivity"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a doctor -d "Alias for status"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a config -d "View or update defaults"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a setup -d "Install AgentInk SKILL.md for coding agents"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a completion -d "Generate shell completions"
complete -c agentink -n "not __fish_seen_subcommand_from ${subcmds}" -a mcp -d "Start optional stdio MCP server"

# Shared styling flags for render, pdf, send
for cmd in render pdf send
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -F
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l title -r -d "Override document title"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l theme -r -f -a "${THEME_LIST.join(" ")}" -d "Styling theme"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l device -r -f -a "${DEVICE_LIST.join(" ")}" -d "Target device"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l layout -r -f -a "${LAYOUT_LIST.join(" ")}" -d "Page layout"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l font -r -f -a "${FONT_LIST.join(" ")}" -d "Font family"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l font-size -r -d "Base font size in pt"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l margin -r -f -a "${MARGIN_LIST.join(" ")}" -d "Page margin"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l color-mode -r -f -a "${COLOR_MODE_LIST.join(" ")}" -d "Color mode"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l color -d "Force color palette"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l mono -d "Force monochrome palette"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l header -d "Show header banner"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l no-header -d "Hide header banner"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l section-numbers -d "Show § section numbers"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l no-section-numbers -d "Hide § section numbers"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l page-numbers -d "Show footer page numbers"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l no-page-numbers -d "Hide footer page numbers"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l sketch-page -d "Append dotted sketch page"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l no-sketch-page -d "Omit dotted sketch page"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l css -r -F -d "Custom CSS file"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l json -d "Output JSON"
end

# render-specific
for cmd in render pdf
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -s o -l out -r -F -d "Output PDF path"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l open -d "Open rendered PDF"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l png-dir -r -a "(__fish_complete_directories)" -d "Preview PNG directory"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l dpi -r -d "PNG DPI"
end

# send-specific
complete -c agentink -n "__fish_seen_subcommand_from send" -l name -r -d "Document name on tablet"
complete -c agentink -n "__fish_seen_subcommand_from send" -l folder -r -d "Scoped folder"
complete -c agentink -n "__fish_seen_subcommand_from send" -l transport -r -f -a "${TRANSPORT_LIST.join(" ")}" -d "Transport"
complete -c agentink -n "__fish_seen_subcommand_from send" -l local-dir -r -a "(__fish_complete_directories)" -d "Local folder directory"
complete -c agentink -n "__fish_seen_subcommand_from send" -l usb-host -r -d "USB web interface URL"
complete -c agentink -n "__fish_seen_subcommand_from send" -l replace -d "Replace existing doc"
complete -c agentink -n "__fish_seen_subcommand_from send" -l save-pdf -r -F -d "Save local PDF copy"
complete -c agentink -n "__fish_seen_subcommand_from send" -l dry-run -d "Validate without uploading"
complete -c agentink -n "__fish_seen_subcommand_from send" -l wait -d "Wait for tablet send-back trigger and auto-pull"
complete -c agentink -n "__fish_seen_subcommand_from send" -l on -r -f -a "tag:agent tag:ready tag:send-back star" -d "Send-back trigger"
complete -c agentink -n "__fish_seen_subcommand_from send" -l wait-out -r -a "(__fish_complete_directories)" -d "Output directory for --wait"
complete -c agentink -n "__fish_seen_subcommand_from send" -l timeout -r -d "Wait timeout in seconds"
complete -c agentink -n "__fish_seen_subcommand_from send" -l archive-folder -r -d "Move doc to folder after pulling"
complete -c agentink -n "__fish_seen_subcommand_from send" -l no-ack -d "Keep star/tag after pulling"
complete -c agentink -n "__fish_seen_subcommand_from send" -l open -d "Open pulled PDF when --wait completes"
complete -c agentink -n "__fish_seen_subcommand_from send" -l notify -d "Show desktop notification on pull"
complete -c agentink -n "__fish_seen_subcommand_from send" -l dpi -r -d "PNG DPI for --wait"
complete -c agentink -n "__fish_seen_subcommand_from send" -l no-png -d "Skip PNG export for --wait"

# watch
complete -c agentink -n "__fish_seen_subcommand_from watch" -l on -r -f -a "tag:agent tag:ready tag:send-back star" -d "Send-back trigger"
complete -c agentink -n "__fish_seen_subcommand_from watch" -s o -l out -r -a "(__fish_complete_directories)" -d "Base output directory"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l folder -r -d "Scoped folder"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l archive-folder -r -d "Move pulled docs to folder"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l no-ack -d "Keep star/tag intact"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l once -d "Pull currently triggered docs once and exit"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l timeout -r -d "Stop watching after N seconds"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l poll-interval -r -d "Fallback poll interval in seconds"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l dpi -r -d "PNG DPI"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l no-png -d "Skip PNG export"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l open -d "Open each pulled PDF"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l notify -d "Show desktop notification on pull"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l exec -r -d "Shell hook command on each pull"
complete -c agentink -n "__fish_seen_subcommand_from watch" -l json -d "Emit NDJSON per pull"

# pull
complete -c agentink -n "__fish_seen_subcommand_from pull" -a "(agentink __complete docs 2>/dev/null)"
complete -c agentink -n "__fish_seen_subcommand_from pull" -l latest -d "Pull most recent document"
complete -c agentink -n "__fish_seen_subcommand_from pull" -s o -l out -r -a "(__fish_complete_directories)" -d "Output directory"
complete -c agentink -n "__fish_seen_subcommand_from pull" -l open -d "Open annotated PDF"
complete -c agentink -n "__fish_seen_subcommand_from pull" -l folder -r -d "Scoped folder"
complete -c agentink -n "__fish_seen_subcommand_from pull" -l transport -r -f -a "${TRANSPORT_LIST.join(" ")}" -d "Transport"
complete -c agentink -n "__fish_seen_subcommand_from pull" -l local-dir -r -a "(__fish_complete_directories)" -d "Local folder directory"
complete -c agentink -n "__fish_seen_subcommand_from pull" -l usb-host -r -d "USB web interface URL"
complete -c agentink -n "__fish_seen_subcommand_from pull" -l dpi -r -d "PNG DPI"
complete -c agentink -n "__fish_seen_subcommand_from pull" -l no-png -d "Skip PNG export"
complete -c agentink -n "__fish_seen_subcommand_from pull" -l json -d "Output JSON"

# list
for cmd in list ls
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l folder -r -d "Scoped folder"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l transport -r -f -a "${TRANSPORT_LIST.join(" ")}" -d "Transport"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l local-dir -r -a "(__fish_complete_directories)" -d "Local folder directory"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l usb-host -r -d "USB web interface URL"
  complete -c agentink -n "__fish_seen_subcommand_from $cmd" -l json -d "Output JSON"
end

# config
complete -c agentink -n "__fish_seen_subcommand_from config" -l theme -r -f -a "${THEME_LIST.join(" ")}" -d "Default theme"
complete -c agentink -n "__fish_seen_subcommand_from config" -l device -r -f -a "${DEVICE_LIST.join(" ")}" -d "Default device"
complete -c agentink -n "__fish_seen_subcommand_from config" -l layout -r -f -a "${CONFIG_LAYOUT_LIST.join(" ")}" -d "Default layout"
complete -c agentink -n "__fish_seen_subcommand_from config" -l font -r -f -a "${CONFIG_FONT_LIST.join(" ")}" -d "Default font"
complete -c agentink -n "__fish_seen_subcommand_from config" -l font-size -r -d "Default font size (pt or auto)"
complete -c agentink -n "__fish_seen_subcommand_from config" -l margin -r -f -a "${CONFIG_MARGIN_LIST.join(" ")}" -d "Default margin"
complete -c agentink -n "__fish_seen_subcommand_from config" -l color-mode -r -f -a "${COLOR_MODE_LIST.join(" ")}" -d "Default color mode"
complete -c agentink -n "__fish_seen_subcommand_from config" -l sketch-page -r -f -a "auto true false" -d "Default sketch page"
complete -c agentink -n "__fish_seen_subcommand_from config" -l folder -r -d "Scoped folder"
complete -c agentink -n "__fish_seen_subcommand_from config" -l trigger -r -f -a "tag:agent tag:ready star" -d "Default send-back trigger"
complete -c agentink -n "__fish_seen_subcommand_from config" -l transport -r -f -a "${TRANSPORT_LIST.join(" ")}" -d "Default transport"
complete -c agentink -n "__fish_seen_subcommand_from config" -l local-dir -r -a "(__fish_complete_directories)" -d "Local directory"
complete -c agentink -n "__fish_seen_subcommand_from config" -l usb-host -r -d "USB web interface URL"
complete -c agentink -n "__fish_seen_subcommand_from config" -l reset -d "Reset to defaults"

# setup & completion
complete -c agentink -n "__fish_seen_subcommand_from setup" -a "${SETUP_TARGETS.join(" ")}"
complete -c agentink -n "__fish_seen_subcommand_from setup" -l project -r -a "(__fish_complete_directories)" -d "Install inside project"
complete -c agentink -n "__fish_seen_subcommand_from setup" -l mcp -d "Print MCP config snippet"
complete -c agentink -n "__fish_seen_subcommand_from setup" -l local-dev -d "Use local checkout in MCP snippet"
complete -c agentink -n "__fish_seen_subcommand_from setup" -l dry-run -d "Preview without writing"
complete -c agentink -n "__fish_seen_subcommand_from setup" -l json -d "Output JSON"

complete -c agentink -n "__fish_seen_subcommand_from completion" -a "${COMPLETION_SHELLS.join(" ")}"
complete -c agentink -n "__fish_seen_subcommand_from completion" -l install -d "Install into standard user directory"

# status / themes / devices
complete -c agentink -n "__fish_seen_subcommand_from status doctor" -l usb-host -r -d "USB web interface host"
complete -c agentink -n "__fish_seen_subcommand_from status doctor themes devices" -l json -d "Output JSON"
`;
}

export function generateCompletionScript(shell: ShellKind): string {
  switch (shell) {
    case "zsh":
      return generateZshCompletion();
    case "bash":
      return generateBashCompletion();
    case "fish":
      return generateFishCompletion();
  }
}

export function getCompletionInstallPath(shell: ShellKind): string {
  const home = os.homedir();
  switch (shell) {
    case "zsh":
      return path.join(home, ".zsh", "completions", "_agentink");
    case "bash":
      return path.join(home, ".local", "share", "bash-completion", "completions", "agentink");
    case "fish":
      return path.join(home, ".config", "fish", "completions", "agentink.fish");
  }
}

export function installCompletionScript(shell: ShellKind): {
  shell: ShellKind;
  path: string;
  instructions: string;
} {
  const dest = getCompletionInstallPath(shell);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, generateCompletionScript(shell), "utf8");

  let instructions: string;
  if (shell === "zsh") {
    instructions =
      `Ensure ~/.zshrc loads ~/.zsh/completions before compinit:\n` +
      `  fpath=(~/.zsh/completions $fpath)\n` +
      `  autoload -Uz compinit && compinit\n` +
      `Or add this single line to ~/.zshrc instead:\n` +
      `  eval "$(agentink completion zsh)"`;
  } else if (shell === "bash") {
    instructions =
      `Restart bash (or add \`source "${dest}"\` to ~/.bashrc if bash-completion is not autoloaded).`;
  } else {
    instructions = `Fish autoloads completions from ${dest} on your next prompt.`;
  }

  return { shell, path: dest, instructions };
}
