import { normalizeFunctionTestValue } from '../../../../H5P.CodeQuestion-6.0/src/scripts/services/function-test-values';

const templates = {
  console: {
    editorSettings: { instructions: 'Lies eine ganze Zahl ein und gib ihr Doppeltes aus.', startingCode: 'zahl = int(input())\n# Gib das Doppelte aus\n' },
    gradingSettings: { gradingMethod: 'ioTestCases', targetCode: 'zahl = int(input())\nprint(zahl * 2)', testCases: [
      { name: 'Positive Zahl', learningGoal: 'Einlesen und Rechnen', inputs: ['3'], outputs: ['6'], failureHint: 'input() liefert Text. Wandle die Eingabe vor dem Rechnen um.' },
      { name: 'Null', learningGoal: 'Grenzfälle', inputs: ['0'], outputs: ['0'], failureHint: 'Was ergibt das Doppelte von null?' },
      { name: 'Negative Zahl', learningGoal: 'Grenzfälle', inputs: ['-2'], outputs: ['-4'] },
    ] },
  },
  function: {
    editorSettings: { instructions: 'Implementiere summe(werte). Gib die Summe der Liste zurück. Für eine leere Liste soll 0 zurückgegeben werden.', startingCode: 'def summe(werte):\n    pass\n' },
    gradingSettings: { gradingMethod: 'functionTests', functionName: 'summe', targetCode: 'def summe(werte):\n    return sum(werte)', testCases: [
      { name: 'Mehrere Werte', learningGoal: 'Summieren', arguments: ['[1, 2, 3]'], expectedResult: '6', failureHint: 'Die Funktion soll das Ergebnis mit return zurückgeben.' },
      { name: 'Leere Liste', learningGoal: 'Grenzfälle', arguments: ['[]'], expectedResult: '0', failureHint: 'Welchen Startwert braucht die Summe?' },
      { name: 'Negative Werte', learningGoal: 'Grenzfälle', arguments: ['[-3, 1]'], expectedResult: '-2' },
    ] },
  },
  oop: {
    editorSettings: { instructions: 'Implementiere die Klasse Rechteck mit __init__(breite, hoehe) und der Methode flaeche(). Die Funktion rechteck_flaeche soll ein Rechteck erzeugen und dessen Fläche zurückgeben.', startingCode: 'class Rechteck:\n    def __init__(self, breite, hoehe):\n        pass\n\n    def flaeche(self):\n        pass\n\ndef rechteck_flaeche(breite, hoehe):\n    return Rechteck(breite, hoehe).flaeche()\n' },
    gradingSettings: { gradingMethod: 'functionTests', functionName: 'rechteck_flaeche', targetCode: 'class Rechteck:\n    def __init__(self, breite, hoehe):\n        self.breite = breite\n        self.hoehe = hoehe\n\n    def flaeche(self):\n        return self.breite * self.hoehe\n\ndef rechteck_flaeche(breite, hoehe):\n    return Rechteck(breite, hoehe).flaeche()', algorithmConstraints: { requiredClassNames: 'Rechteck', requiredMethodNames: 'Rechteck.flaeche', requireConstructor: true, requireObjectInstantiation: true }, testCases: [
      { name: 'Rechteck', learningGoal: 'Klassen und Methoden', arguments: ['3', '4'], expectedResult: '12' },
      { name: 'Fläche null', learningGoal: 'Grenzfälle', arguments: ['0', '4'], expectedResult: '0' },
    ] },
  },
  graphics: {
    editorSettings: { instructions: 'Zeichne mit turtle ein Quadrat. Verändere anschließend die Seitenlänge und die Farbe.', startingCode: 'import turtle\n\nstift = turtle.Turtle()\nfor _ in range(4):\n    stift.forward(80)\n    stift.right(90)\n' },
    gradingSettings: { gradingMethod: 'please_choose', testCases: [] },
  },
};

/**
 *
 * @param name
 */
export function createPythonTaskTemplate(name) {
  if (!templates[name]) throw new Error('Unknown task template');
  return { contentType: 'ide_only', pythonRunner: 'pyodide',
    advancedOptions: { disableOutputPopups: true, isolatedExecution: name !== 'graphics', execLimit: 10000 },
    ...JSON.parse(JSON.stringify(templates[name])) };
}

/**
 * Matches a plain single assignment and captures indentation, target and
 * right-hand side.
 */
const SIMPLE_ASSIGNMENT = /^(\s*)([A-Za-z_]\w*)\s*=\s*(\S.*)$/;
const IDENTIFIERS = /[A-Za-z_]\w*/g;
const LITERAL_NAMES = new Set(['True', 'False', 'None']);
const STRING_QUOTE = /["']/;

/**
 * Cuts a trailing comment off a code line without touching a `#` that belongs
 * to a string literal. A plain regular expression would truncate
 * `x = "a # " + f()` to `x = "a`, hide the call behind the string and suggest a
 * swap whose evaluation order can be observed.
 * @param {string} text One authored code line.
 * @returns {string} The line without its comment.
 */
function stripComment(text) {
  let quote = null;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];

    if (quote) {
      if (character === '\\') {
        index += 1;
      }
      else if (character === quote) {
        quote = null;
      }
      continue;
    }

    if (STRING_QUOTE.test(character)) {
      quote = character;
      continue;
    }

    if (character === '#' && (index === 0 || /\s/.test(text[index - 1]))) {
      return text.slice(0, index);
    }
  }

  return text;
}

/**
 * Describes a Parsons line that is a pure assignment, i.e. one whose position
 * relative to other pure assignments cannot change what the program does.
 * Augmented assignments, chained assignments, calls and line continuations are
 * rejected: their evaluation order can be observable (output, state, errors).
 * @param {string} code One authored code line.
 * @returns {object|null} `{ indent, name, reads }` or null when the line is not a pure assignment.
 */
function analyzeAssignment(code) {
  const text = stripComment(String(code ?? '')).replace(/\s+$/, '');
  const match = SIMPLE_ASSIGNMENT.exec(text);

  if (!match || text.endsWith('\\')) {
    return null;
  }

  const [, indent, name, expression] = match;

  // Calls (`input(...)`, `print(...)`), chains (`a = b = 1`), comparisons and
  // augmented forms keep an observable order and must not be suggested.
  if (expression.includes('(') || expression.includes('=') || expression.includes(';')) {
    return null;
  }

  const reads = (expression.match(IDENTIFIERS) || []).filter((identifier) => !LITERAL_NAMES.has(identifier));

  return { indent, name, reads };
}

/**
 * Finds runs of consecutive Parsons lines whose order is interchangeable
 * because they are pure assignments on the same indentation that never read
 * each other's target. Authors otherwise have to spot those by hand, and a
 * learner who swaps them writes a correct program that exact-order grading
 * would reject.
 * @param {Array<object>} lines `parsons.lines` as authored.
 * @returns {Array<object>} Blocks as `{ start, end }` zero-based inclusive indexes.
 */
export function interchangeableBlocks(lines) {
  const blocks = [];
  let current = null;

  (Array.isArray(lines) ? lines : []).forEach((line, index) => {
    const assignment = analyzeAssignment(line?.code);

    if (!assignment) {
      current = null;
      return;
    }

    const extendsCurrent = current
      && current.indent === assignment.indent
      && current.members.every((member) => member.name !== assignment.name
        && !member.reads.includes(assignment.name)
        && !assignment.reads.includes(member.name));

    if (extendsCurrent) {
      current.members.push(assignment);
      current.end = index;
      return;
    }

    current = { indent: assignment.indent, start: index, end: index, members: [assignment] };
    blocks.push(current);
  });

  return blocks
    .filter((block) => block.end > block.start)
    .map((block) => ({ start: block.start, end: block.end }));
}

/**
 * Returns the block label used for a run of interchangeable lines.
 * @param {number} start Zero-based index of the block's first line.
 * @returns {string} Label stored in `orderGroup`.
 */
export function orderGroupLabel(start) {
  return `block_${start + 1}`;
}

/**
 * Whether the interchangeable lines of a block already carry its label.
 * @param {Array<object>} lines `parsons.lines` as authored.
 * @param {number} start Zero-based index of the block's first line.
 * @param {number} end Zero-based index of the block's last line.
 * @returns {boolean} True when every member is labelled.
 */
export function isBlockLabelled(lines, start, end) {
  const label = orderGroupLabel(start);

  for (let index = start; index <= end; index += 1) {
    if (String(lines[index]?.orderGroup ?? '').trim() !== label) {
      return false;
    }
  }

  return true;
}

/**
 * Writes block labels for the given runs and clears labels of all other lines,
 * so repeated detection cannot leave stale labels behind. Labels are authoring
 * data only; the player derives interchangeable slots from them.
 * @param {object} gradingSettings Grading settings as authored.
 * @param {Array<object>} blocks Blocks as `{ start, end }`.
 * @returns {object} Copy of the grading settings with block labels applied.
 */
export function applyParsonsOrderGroups(gradingSettings, blocks) {
  const next = JSON.parse(JSON.stringify(gradingSettings || {}));
  const lines = next.parsons?.lines || [];

  lines.forEach((line) => {
    delete line.orderGroup;
  });

  (blocks || []).forEach(({ start, end }) => {
    for (let index = start; index <= end; index += 1) {
      if (lines[index]) {
        lines[index].orderGroup = orderGroupLabel(start);
      }
    }
  });

  return next;
}

/**
 * Grading methods the base class handles as answer forms: they never create a
 * code tester and never count a failed check.
 */
const ANSWER_FORM_METHODS = new Set(['multipleChoice', 'sortItems', 'parsons', 'matching', 'shortAnswer']);

/**
 * Structural checks do not execute or change the task. Messages are localization keys.
 * @param params
 */
export function inspectPythonTask(params) {
  const issues = [];
  const add = (key, index = null, path = '', position = null) => issues.push({ key, index, path, position });
  const grading = params.gradingSettings || {};
  const cases = grading.testCases || [];
  const method = grading.gradingMethod;
  const constraints = grading.algorithmConstraints || {};
  if (!params.editorSettings?.instructions?.trim()) add('assistantMissingInstructions', null, 'editorSettings/instructions');
  if (['ioTestCases', 'functionTests'].includes(method)) {
    if (!cases.length) add('assistantMissingTests', null, 'gradingSettings/testCases');
    if (cases.length && cases.every((test) => test.hidden)) add('assistantAllHidden', null, 'gradingSettings/testCases');
    if (!grading.targetCode?.trim()) add('assistantMissingSolution', null, 'gradingSettings/targetCode');
    if (method === 'functionTests' && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(grading.functionName || '')) add('assistantInvalidFunction', null, 'gradingSettings/functionName');
    cases.forEach((test, index) => {
      const path = `gradingSettings/testCases/${index}`;
      if (test.weight !== undefined && (!Number.isInteger(Number(test.weight)) || Number(test.weight) < 1 || Number(test.weight) > 100)) add('assistantInvalidWeight', index, `${path}/weight`);
      if (method === 'functionTests') {
        const values = [[test.expectedResult, `${path}/expectedResult`],
          ...(test.arguments || []).map((arg, i) => [arg?.argument ?? arg, `${path}/arguments/${i}`])];
        values.forEach(([value, fieldPath]) => {
          const position = jsonErrorPosition(value);
          if (position) add('assistantInvalidJson', index, fieldPath, position);
        });
      }
      if (method === 'ioTestCases' && !Array.isArray(test.outputs)) add('assistantMissingOutputs', index, `${path}/outputs`);
    });
  }
  if (constraints.requireInheritance && constraints.forbidInheritance) add('assistantConflictingInheritance', null, 'gradingSettings/algorithmConstraints');
  if (method !== 'functionTests' && Object.values(constraints).some((value) => value === true)) add('assistantInactiveConstraints', null, 'gradingSettings/gradingMethod');
  if (method === 'parsons') {
    const lines = grading.parsons?.lines || [];
    lines.forEach((line, index) => {
      // The player silently drops empty lines; blocks the author separated by
      // a blank line would move together without any warning.
      if (!String(line?.code ?? '').trim()) {
        add('assistantParsonsBlankLine', index, `gradingSettings/parsons/lines/${index}`);
      }
    });
    interchangeableBlocks(lines).forEach(({ start, end }) => {
      if (isBlockLabelled(lines, start, end)) return;
      add('assistantInterchangeableLines', start, `gradingSettings/parsons/lines/${start}`);
    });
  }
  // Failed checks are not counted for answer forms, so a worked example
  // authored for one of them can never reveal.
  if (ANSWER_FORM_METHODS.has(method) && params.workedExampleSettings?.enable) {
    add('assistantInactiveWorkedExample', null, 'workedExampleSettings');
  }
  return issues;
}

/**
 *
 * @param params
 * @param testCase
 */
export function referenceCheckCode(params, testCase) {
  const code = params.gradingSettings.targetCode || '';
  if (params.gradingSettings.gradingMethod !== 'functionTests') return code;
  const args = (testCase.arguments || []).map((arg) => JSON.parse(normalizeFunctionTestValue(arg?.argument ?? arg)));
  const expected = JSON.parse(normalizeFunctionTestValue(testCase.expectedResult));
  return `${code}\nimport json as _h5p_author_json\n_h5p_author_args = _h5p_author_json.loads(${JSON.stringify(JSON.stringify(args))})\n_h5p_author_expected = _h5p_author_json.loads(${JSON.stringify(JSON.stringify(expected))})\nassert ${params.gradingSettings.functionName}(*_h5p_author_args) == _h5p_author_expected, 'Reference result differs from expected result'\n`;
}

export const EXPECTED_MARKER = '__H5P_EXPECTED__:';

const hasText = (value) => String(value ?? '').trim() !== '';

/**
 * Lists the test cases whose expected value is still empty and can therefore
 * be filled from the reference solution. Existing values are never touched.
 * @param {object} params Content parameters.
 * @returns {number[]} Zero-based test case indexes.
 */
export function testCasesNeedingExpectation(params) {
  const grading = params.gradingSettings || {};
  const cases = grading.testCases || [];
  if (grading.gradingMethod === 'functionTests') {
    return cases.flatMap((test, index) => (hasText(normalizeFunctionTestValue(test.expectedResult)) ? [] : [index]));
  }
  if (grading.gradingMethod === 'ioTestCases') {
    return cases.flatMap((test, index) => ((test.outputs || []).some((value) => hasText(value?.output ?? value)) ? [] : [index]));
  }
  return [];
}

/**
 * Builds Python source that prints the reference function's return value for
 * one test case as JSON, so it can become the expected result.
 * The value must survive a JSON round trip; otherwise the player's equality
 * check (tuples vs. lists, sets, ...) would later contradict the stored value.
 * @param {object} params Content parameters.
 * @param {object} testCase Test case with JSON arguments.
 * @returns {string} Python source.
 */
export function expectedValueCode(params, testCase) {
  const grading = params.gradingSettings || {};
  const args = (testCase.arguments || []).map((arg) => JSON.parse(normalizeFunctionTestValue(arg?.argument ?? arg)));
  return `${grading.targetCode || ''}
import json as _h5p_author_json
_h5p_author_args = _h5p_author_json.loads(${JSON.stringify(JSON.stringify(args))})
_h5p_author_actual = ${grading.functionName}(*_h5p_author_args)
_h5p_author_text = _h5p_author_json.dumps(_h5p_author_actual)
assert _h5p_author_json.loads(_h5p_author_text) == _h5p_author_actual, 'The return value cannot be written as JSON (for example tuples or sets)'
print(${JSON.stringify(EXPECTED_MARKER)} + _h5p_author_text)
`;
}

/**
 * Extracts the generated JSON value from the captured program output.
 * @param {string} output Captured output of {@link expectedValueCode}.
 * @returns {string|null} JSON text, or null if the marker line is missing.
 */
export function parseExpectedValue(output) {
  const line = String(output || '').split(/\r?\n/).find((entry) => entry.startsWith(EXPECTED_MARKER));
  return line === undefined ? null : line.slice(EXPECTED_MARKER.length);
}

/**
 * Converts captured console output into expected output lines.
 * @param {string} output Captured output of the reference solution.
 * @returns {string[]} Trimmed lines without trailing empty lines.
 */
export function outputToExpectedLines(output) {
  const lines = String(output || '').replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim());
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * Returns a copy of the grading settings with generated expectations filled in.
 * @param {object} gradingSettings Current grading settings.
 * @param {Map<number, string|string[]>} generated Values by test case index.
 * @returns {object} New grading settings.
 */
export function applyGeneratedExpectations(gradingSettings, generated) {
  const next = JSON.parse(JSON.stringify(gradingSettings));
  generated.forEach((value, index) => {
    const testCase = next.testCases[index];
    if (!testCase) return;
    if (next.gradingMethod === 'functionTests') testCase.expectedResult = value;
    else testCase.outputs = value;
  });
  return next;
}

/** Return a JSON parser location using Chromium/Firefox diagnostics or EOF. */
export function jsonErrorPosition(value) {
  const text = normalizeFunctionTestValue(value);
  try {
    JSON.parse(text);
    return null;
  }
  catch (error) {
    const coordinates = /line (\d+) column (\d+)/i.exec(error.message);
    if (coordinates) return { line: Number(coordinates[1]), column: Number(coordinates[2]) };
    const offset = /position (\d+)/i.exec(error.message);
    const prefix = text.slice(0, offset ? Number(offset[1]) : text.length);
    const lines = prefix.split('\n');
    return { line: lines.length, column: lines[lines.length - 1].length + 1 };
  }
}

/** Find learner-source frames, ignoring the generated reference checker. */
export function pythonErrorPosition(message, source) {
  const frames = [...String(message).matchAll(/File "<(?:exec|unknown|h5p-learner-code)>", line (\d+)/g)];
  const lines = String(source || '').split('\n').length;
  const frame = frames.reverse().find((match) => Number(match[1]) <= lines);
  return frame ? { line: Number(frame[1]), column: 1 } : null;
}
