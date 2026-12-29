// Prompt patterns that any CLI may print. Agent-specific wording lives in that agent's adapter.
// Every matcher takes the non-empty lines at the bottom of the screen.

const YES_NO = /[([]\s*y(es)?\s*\/\s*n(o)?\s*[)\]]\s*[:?]?\s*$/i;
const PRESS_KEY = /press (enter|return|any key)( to continue)?[\s.…:]*$/i;

function genericPrompt(lines) {
  const last = lines[lines.length - 1] || '';
  return YES_NO.test(last) || PRESS_KEY.test(last);
}

// A menu as agent TUIs draw it: a cursor on one option, plus either a key hint or a question whose
// selected option is numbered or a yes/no. The cursor alone is not enough, because the agents' own input
// box uses the same character ("\u276f fix the login bug").
const CURSOR_LINE = /^[\s\u2502|]*[\u276f\u203a>]\s*\S/;
const CURSOR_ON_ANSWER = /^[\s\u2502|]*[\u276f\u203a>]\s*(\d+\.\s|yes\b|no\b)/i;

function menuPrompt(lines, { hint, question }) {
  if (lines.some(line => CURSOR_LINE.test(line)) && lines.some(line => hint.test(line))) return true;
  const asked = lines.findIndex(line => question.test(line));
  return asked >= 0 && lines.slice(asked).some(line => CURSOR_ON_ANSWER.test(line));
}

module.exports = { genericPrompt, menuPrompt };
