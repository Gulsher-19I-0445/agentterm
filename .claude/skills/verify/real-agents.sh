# Source this in Git Bash from the repository root to drive the real Claude Code and Copilot CLI without an account:
#   . .claude/skills/verify/real-agents.sh RUN
# It starts the scripted model (mock-model.js) and a run whose agents use it, and defines `drive` for that run.
# End with `drive stop; kill $MOCK_PID`.

RUN_NAME=$1
RUN="$(cygpath "$TEMP")/agentterm-verify/$RUN_NAME"
PORT=${2:-8765}
drive() { node .claude/skills/verify/drive.js "$@" --run "$RUN_NAME"; }

# The agents must not take this shell for an agent or a terminal of their own. In Windows Terminal, Copilot
# offers to edit the user's terminal settings.
for name in $(env | grep -oE '^(CLAUDECODE|CLAUDE_[A-Z_]*|AI_AGENT|WT_[A-Z_]*|TERM_PROGRAM)=' | tr -d =); do unset "$name"; done
export ANTHROPIC_BASE_URL="http://127.0.0.1:$PORT" ANTHROPIC_AUTH_TOKEN=mock DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
export COPILOT_OFFLINE=true COPILOT_PROVIDER_BASE_URL="http://127.0.0.1:$PORT" COPILOT_PROVIDER_TYPE=anthropic COPILOT_PROVIDER_API_KEY=mock COPILOT_MODEL=claude-sonnet-5-6

node .claude/skills/verify/mock-model.js "$PORT" > "${TMPDIR:-/tmp}/mock-model-$RUN_NAME.log" 2>&1 &
MOCK_PID=$!
drive launch
mkdir -p "$RUN/scratch/claude"
node -e '
const [repo, file] = process.argv.slice(1);
const trusted = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true };
require("fs").writeFileSync(file, JSON.stringify({ hasCompletedOnboarding: true, theme: "dark", projects: { [repo]: trusted, [repo.replace(/\\/g, "/")]: trusted } }));
' "$(cygpath -w "$RUN/scratch/demo repo")" "$RUN/scratch/claude/.claude.json"
