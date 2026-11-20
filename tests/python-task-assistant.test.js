import PythonTaskAssistantWidget from '../src/scripts/python-task-assistant-widget';
import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import {
  applyGeneratedExpectations, createPythonTaskTemplate, expectedValueCode, inspectPythonTask, jsonErrorPosition,
  outputToExpectedLines, parseExpectedValue, pythonErrorPosition, referenceCheckCode, testCasesNeedingExpectation,
} from '../src/scripts/services/python-task-assistant';

describe('Python task templates and checks', () => {
  it.each(['console', 'function', 'oop'])('provides a consistent %s task with passing reference tests', (name) => {
    const params = createPythonTaskTemplate(name);
    expect(inspectPythonTask(params)).toEqual([]);
    for (const testCase of params.gradingSettings.testCases) {
      const input = (testCase.inputs || []).join('\n') + '\n';
      const output = execFileSync('python3', ['-c', referenceCheckCode(params, testCase)], { input, encoding: 'utf8' });
      if (name === 'console') expect(output.trim()).toBe(testCase.outputs.join('\n'));
    }
  });
  it('returns independent templates and keeps graphics out of worker mode', () => {
    const first = createPythonTaskTemplate('function');
    first.gradingSettings.testCases[0].expectedResult = '999';
    expect(createPythonTaskTemplate('function').gradingSettings.testCases[0].expectedResult).toBe('6');
    expect(createPythonTaskTemplate('graphics').advancedOptions.isolatedExecution).toBe(false);
  });
  it('reports malformed function tests, contradictory rules and hidden-only tests', () => {
    const params = createPythonTaskTemplate('function');
    params.gradingSettings.algorithmConstraints = { requireInheritance: true, forbidInheritance: true };
    params.gradingSettings.testCases = [{ hidden: true, weight: 0, arguments: ['invalid'], expectedResult: 'None' }];
    expect(inspectPythonTask(params).map((issue) => issue.key)).toEqual([
      'assistantAllHidden', 'assistantInvalidWeight', 'assistantInvalidJson', 'assistantInvalidJson', 'assistantConflictingInheritance',
    ]);
  });
  it('fails a reference solution whose return value contradicts the test', () => {
    const params = createPythonTaskTemplate('function');
    params.gradingSettings.targetCode = 'def summe(werte): return 99';
    expect(() => execFileSync('python3', ['-c', referenceCheckCode(params, params.gradingSettings.testCases[0])], { stdio: 'pipe' })).toThrow();
  });
  it('previews without mutations and rebuilds confirmed settings while preserving learning pages and URLs', () => {
    const parent = { params: { contents: [{ text: 'Keep me' }], editorSettings: { startingCode: 'old' },
      advancedOptions: { externalLibraryUrls: 'pyodide: https://example.test/python/' } }, ready: vi.fn() };
    const originalReady = parent.ready;
    const ready = vi.fn();
    const fields = {};
    ['editorSettings', 'gradingSettings'].forEach((name) => {
      fields[name] = { replaceParameters: (value) => { parent.params[name] = value; parent.ready(ready); } };
    });
    ['contentType', 'pythonRunner'].forEach((name) => {
      fields[name] = { $select: { val(value) { parent.params[name] = value; return this; }, trigger: vi.fn() } };
    });
    fields.advancedOptions = { field: { name: 'advancedOptions', fields: [] }, children: [], $content: { empty: vi.fn() },
      setValue: (_field, value) => { parent.params.advancedOptions = value; } };
    H5PEditor.findField.mockImplementation((name) => fields[name]);
    H5PEditor.removeChildren = vi.fn();
    H5PEditor.processSemanticsChunk = vi.fn();
    const widget = new PythonTaskAssistantWidget(parent, { label: 'Assistant' });
    widget.select.value = 'function';
    widget.previewTemplate();
    expect(parent.params.editorSettings.startingCode).toBe('old');
    widget.applyTemplate();
    expect(parent.params.gradingSettings.gradingMethod).toBe('functionTests');
    expect(parent.params.contents).toEqual([{ text: 'Keep me' }]);
    expect(parent.params.advancedOptions.externalLibraryUrls).toContain('example.test');
    expect(parent.params.advancedOptions.isolatedExecution).toBe(true);
    expect(parent.ready).toBe(originalReady);
    expect(ready).toHaveBeenCalledTimes(2);
    widget.remove();
  });

});


describe('diagnostic locations', () => {
  it('points to the exact argument and JSON line/column', () => {
    const params = createPythonTaskTemplate('function');
    params.gradingSettings.testCases[0].arguments = ['3', '[1,\n bad]'];
    const [issue] = inspectPythonTask(params);
    expect(issue.path).toBe('gradingSettings/testCases/0/arguments/1');
    expect(issue.position.line).toBe(2);
    expect(issue.position.column).toBeGreaterThan(1);
    expect(jsonErrorPosition('')).toEqual({ line: 1, column: 1 });
    expect(jsonErrorPosition('null')).toBeNull();
  });

  it('uses the innermost source frame and excludes generated assertions', () => {
    const message = 'File "<h5p-learner-code>", line 8\nFile "<h5p-learner-code>", line 2\nZeroDivisionError';
    expect(pythonErrorPosition(message, 'def f():\n    return 1/0')).toEqual({ line: 2, column: 1 });
    expect(pythonErrorPosition('File "<h5p-learner-code>", line 99', 'pass')).toBeNull();
    expect(pythonErrorPosition('File "<unknown>", line 1', 'def f(')).toEqual({ line: 1, column: 1 });
  });
});


describe('H5P-encoded function values', () => {
  it.each([
    ['&quot;Ada&quot;', '&quot;Ada&quot;'],
    ['{&quot;name&quot;: &quot;Ada&quot;}', '{&quot;name&quot;: &quot;Ada&quot;}'],
    ['"&lt;"', '"&lt;"'],
  ])('checks and executes JSON values consistently with the player: %s', (argument, expectedResult) => {
    const params = createPythonTaskTemplate('function');
    params.gradingSettings.functionName = 'identity';
    params.gradingSettings.targetCode = 'def identity(value): return value';
    const testCase = { arguments: [argument], expectedResult };
    params.gradingSettings.testCases = [testCase];
    expect(inspectPythonTask(params)).toEqual([]);
    expect(() => execFileSync('python3', ['-c', referenceCheckCode(params, testCase)])).not.toThrow();
  });

  it('locates malformed JSON in the decoded editor text', () => {
    expect(jsonErrorPosition('{&quot;name&quot;:}')).toEqual(jsonErrorPosition('{"name":}'));
  });
});


describe('expected value generation from the reference solution', () => {
  it('lists only tests with an empty expected value', () => {
    const params = createPythonTaskTemplate('function');
    params.gradingSettings.testCases = [
      { arguments: ['[1, 2]'], expectedResult: '3' },
      { arguments: ['[]'], expectedResult: '' },
      { arguments: ['[5]'] },
      { arguments: ['[7]'], expectedResult: '   ' },
    ];
    expect(testCasesNeedingExpectation(params)).toEqual([1, 2, 3]);

    const io = createPythonTaskTemplate('console');
    io.gradingSettings.testCases = [{ inputs: ['1'], outputs: ['2'] }, { inputs: ['1'], outputs: [''] }, { inputs: ['1'] }];
    expect(testCasesNeedingExpectation(io)).toEqual([1, 2]);

    io.gradingSettings.gradingMethod = 'targetImage';
    expect(testCasesNeedingExpectation(io)).toEqual([]);
  });

  it('prints the reference return value as JSON that the player will accept', () => {
    const params = createPythonTaskTemplate('function');
    const run = (target, args) => {
      params.gradingSettings.targetCode = target;
      return parseExpectedValue(execFileSync('python3', ['-c', expectedValueCode(params, { arguments: args })], { encoding: 'utf8' }));
    };
    expect(run('def summe(werte):\n    return sum(werte)', ['[1, 2, 3]'])).toBe('6');
    expect(run('def summe(werte):\n    return {"a": [1, None]}', ['[]'])).toBe('{"a": [1, null]}');
    expect(run('def summe(werte):\n    return "Ada"', ['[]'])).toBe('"Ada"');
    expect(run('def summe(werte):\n    print("noise")\n    return werte[0]', ['[&quot;x&quot;]'])).toBe('"x"');
  });

  it('rejects return values that would not equal their JSON form', () => {
    const params = createPythonTaskTemplate('function');
    params.gradingSettings.targetCode = 'def summe(werte):\n    return (1, 2)';
    expect(() => execFileSync('python3', ['-c', expectedValueCode(params, { arguments: ['[]'] })], { stdio: 'pipe' })).toThrow();
  });

  it('extracts the marker line and converts console output to expected lines', () => {
    expect(parseExpectedValue('noise\n__H5P_EXPECTED__:[1, 2]\n')).toBe('[1, 2]');
    expect(parseExpectedValue('nothing')).toBeNull();
    expect(outputToExpectedLines('a \r\nb\n\n')).toEqual(['a', 'b']);
    expect(outputToExpectedLines('')).toEqual([]);
  });

  it('fills only the requested values without mutating the original settings', () => {
    const grading = createPythonTaskTemplate('function').gradingSettings;
    grading.testCases[1].expectedResult = '';
    const next = applyGeneratedExpectations(grading, new Map([[1, '0'], [9, 'ignored']]));
    expect(next.testCases[1].expectedResult).toBe('0');
    expect(next.testCases[0].expectedResult).toBe('6');
    expect(grading.testCases[1].expectedResult).toBe('');

    const io = createPythonTaskTemplate('console').gradingSettings;
    expect(applyGeneratedExpectations(io, new Map([[0, ['6', '7']]])).testCases[0].outputs).toEqual(['6', '7']);
  });
});
