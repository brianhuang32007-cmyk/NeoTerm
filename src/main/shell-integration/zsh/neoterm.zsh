# NeoTerm shell integration, step 2. Loaded once per interactive zsh.
#
# It tells NeoTerm three things using invisible escape sequences:
#   - the current directory (tab titles, status bar, "new tab here")
#   - when a command starts, and what it was
#   - when a command ends, and its exit status
#
# It also sets a cleaner prompt, but only if yours is still the stock zsh one
# and Settings > Shell > NeoTerm prompt is on.

[[ -n "$__neoterm_loaded" ]] && return
typeset -g __neoterm_loaded=1
typeset -g __neoterm_running=
typeset -g __neoterm_prompt_state=
typeset -g __neoterm_last_prompt=

autoload -Uz add-zsh-hook

# Branch name for the directory, read straight from .git so no process starts.
__neoterm_git_branch() {
  emulate -L zsh
  local dir=$PWD gitdir head line
  REPLY=
  while true; do
    if [[ -d $dir/.git ]]; then
      gitdir=$dir/.git
      break
    elif [[ -f $dir/.git ]]; then
      read -r line < $dir/.git 2>/dev/null
      gitdir=${line#gitdir: }
      [[ $gitdir != /* ]] && gitdir=$dir/$gitdir
      break
    fi
    [[ $dir == / || -z $dir ]] && return
    dir=${dir:h}
  done
  [[ -r $gitdir/HEAD ]] || return
  read -r head < $gitdir/HEAD 2>/dev/null
  if [[ $head == 'ref: refs/heads/'* ]]; then
    REPLY=${head#ref: refs/heads/}
  else
    REPLY=${head[1,7]}
  fi
}

__neoterm_set_prompt() {
  # Decide once, after your .zshrc has run, whether the prompt is still stock.
  if [[ -z $__neoterm_prompt_state ]]; then
    case $PROMPT in
      '%n@%m %1~ %# '|'%m%# '|'%n@%m %~ %# '|'%n@%m %1~ %#') __neoterm_prompt_state=on ;;
      *) __neoterm_prompt_state=off ;;
    esac
  elif [[ $__neoterm_prompt_state == on && $PROMPT != $__neoterm_last_prompt ]]; then
    # You changed the prompt yourself, so leave it alone from here on.
    __neoterm_prompt_state=off
  fi
  [[ $__neoterm_prompt_state == on ]] || return

  local branch=
  __neoterm_git_branch
  [[ -n $REPLY ]] && branch=" %F{8}${REPLY//\%/%%}%f"
  # user@host in the default color and the theme's magenta, then the folder,
  # the git branch, and a % that turns red after a failed command.
  PROMPT="%n%F{magenta}@%m%f %(5~|%-1~/…/%2~|%~)${branch} %(?..%F{red})%#%f "
  __neoterm_last_prompt=$PROMPT
}

# Tab settings in NeoTerm can point this shell's `git push` at a repo. The app
# can't change a running shell's environment, so it leaves a file of exports
# here; read it (once) before each command and at each prompt.
__neoterm_tab_env() {
  [[ -n $NEOTERM_TAB_ENV && -r $NEOTERM_TAB_ENV ]] || return 0
  builtin source "$NEOTERM_TAB_ENV"
  command rm -f -- "$NEOTERM_TAB_ENV"
}

__neoterm_precmd() {
  local ret=$?
  __neoterm_tab_env
  if [[ -n $__neoterm_running ]]; then
    builtin printf '\e]133;D;%s\a' $ret
    __neoterm_running=
  fi
  builtin printf '\e]7;file://%s%s\a' "$HOST" "${PWD//\%/%25}"
  [[ -n $NEOTERM_PROMPT ]] && __neoterm_set_prompt
  builtin printf '\e]133;A\a'
}

__neoterm_preexec() {
  __neoterm_tab_env
  __neoterm_running=1
  local cmd=${1//[[:cntrl:]]/ }
  builtin printf '\e]7701;C;%s\a' "${cmd[1,300]}"
  builtin printf '\e]133;C\a'
}

add-zsh-hook precmd __neoterm_precmd
add-zsh-hook preexec __neoterm_preexec
