# NeoTerm shell integration, step 1.
#
# NeoTerm starts zsh with ZDOTDIR pointing at this folder so this file runs
# first. It puts ZDOTDIR back the way it was, runs your own .zshenv, and then
# loads neoterm.zsh. Your .zprofile, .zshrc and .zlogin load normally after it.
# Turn this off in Settings > Shell > Shell integration.

if [[ -n "${NEOTERM_ORIG_ZDOTDIR+x}" ]]; then
  export ZDOTDIR="$NEOTERM_ORIG_ZDOTDIR"
  unset NEOTERM_ORIG_ZDOTDIR
else
  unset ZDOTDIR
fi

if [[ -r "${ZDOTDIR:-$HOME}/.zshenv" ]]; then
  source "${ZDOTDIR:-$HOME}/.zshenv"
fi

if [[ -o interactive && -r "${NEOTERM_INTEGRATION_DIR}/neoterm.zsh" ]]; then
  source "${NEOTERM_INTEGRATION_DIR}/neoterm.zsh"
fi
