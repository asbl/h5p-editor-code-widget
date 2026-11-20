import { beforeEach, describe, expect, it, vi } from 'vitest';
import PythonTaskAssistantWidget from '../src/scripts/python-task-assistant-widget';
import { createPythonTaskTemplate } from '../src/scripts/services/python-task-assistant';

const { run, stop, clients } = vi.hoisted(() => ({ run: vi.fn(), stop: vi.fn(), clients: [] }));
vi.mock('../../H5P.PythonQuestion-6.0/src/scripts/runtime/services/pyodide-worker-client', () => ({
  default: class {
    constructor(options) { this.options = options; clients.push(this); }
    run(...args) { return run(this, ...args); }
    stop() { stop(); }
  },
}));

beforeEach(() => { run.mockReset(); stop.mockReset(); clients.length = 0; });

function functionParams() {
  const params = createPythonTaskTemplate('function');
  params.gradingSettings.testCases = [
    { name: 'Gefüllt', arguments: ['[1, 2, 3]'], expectedResult: '6' },
    { name: 'Leer', arguments: ['[4, 5]'], expectedResult: '' },
  ];
  return params;
}

describe('generating expected values', () => {
  it('shows a preview and does not touch the form until confirmed', async () => {
    const params = functionParams();
    run.mockImplementation(async (client) => {
      client.options.onOutput('__H5P_EXPECTED__:9\n');
      return { stopped: false };
    });
    const widget = new PythonTaskAssistantWidget({ params }, {});

    await widget.generateExpectations();

    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][1]).toContain('_h5p_author_json.loads');
    expect(widget.output.textContent).toContain('assistantGeneratedPreview');
    expect(widget.output.textContent).toContain('2: 9');
    expect(widget.confirmGenerate.hidden).toBe(false);
    expect(params.gradingSettings.testCases[1].expectedResult).toBe('');
    expect(widget.generate.disabled).toBe(false);
    widget.remove();
  });

  it('writes the confirmed values by replacing the grading parameters', async () => {
    const params = functionParams();
    run.mockImplementation(async (client) => {
      client.options.onOutput('__H5P_EXPECTED__:9\n');
      return { stopped: false };
    });
    const parent = { params, ready: vi.fn() };
    const replaceParameters = vi.fn((value) => { params.gradingSettings = value; });
    H5PEditor.findField.mockImplementation((name) => (name === 'gradingSettings' ? { replaceParameters } : null));
    const widget = new PythonTaskAssistantWidget(parent, {});

    await widget.generateExpectations();
    widget.confirmGenerate.click();

    expect(replaceParameters).toHaveBeenCalledTimes(1);
    expect(params.gradingSettings.testCases[1].expectedResult).toBe('9');
    expect(params.gradingSettings.testCases[0].expectedResult).toBe('6');
    expect(widget.output.textContent).toContain('assistantGenerated');
    expect(widget.confirmGenerate.hidden).toBe(true);
    widget.remove();
  });

  it('generates expected console output lines', async () => {
    const params = createPythonTaskTemplate('console');
    params.gradingSettings.testCases = [{ inputs: ['3'], outputs: [''] }];
    run.mockImplementation(async (client) => {
      expect(await client.options.onInput()).toBe('3');
      client.options.onOutput('6\n');
      return { stopped: false };
    });
    const replaceParameters = vi.fn((value) => { params.gradingSettings = value; });
    H5PEditor.findField.mockReturnValue({ replaceParameters });
    const widget = new PythonTaskAssistantWidget({ params, ready: vi.fn() }, {});

    await widget.generateExpectations();
    widget.confirmGenerate.click();

    expect(params.gradingSettings.testCases[0].outputs).toEqual(['6']);
    widget.remove();
  });

  it('reports when every test already has an expected value', async () => {
    const params = createPythonTaskTemplate('function');
    const widget = new PythonTaskAssistantWidget({ params }, {});

    await widget.generateExpectations();

    expect(widget.output.textContent).toContain('assistantNothingToGenerate');
    expect(run).not.toHaveBeenCalled();
    widget.remove();
  });

  it('links invalid arguments to the field instead of running the reference', async () => {
    const params = functionParams();
    params.gradingSettings.testCases[1].arguments = ['[1,'];
    const widget = new PythonTaskAssistantWidget({ params }, {});

    await widget.generateExpectations();

    expect(run).not.toHaveBeenCalled();
    expect(widget.output.textContent).toContain('assistantInvalidJson');
    expect(widget.output.querySelector('button')).not.toBeNull();
    expect(widget.confirmGenerate.hidden).toBe(true);
    widget.remove();
  });

  it('points at the reference solution when it raises an error', async () => {
    const params = functionParams();
    run.mockRejectedValue(new Error('File "<h5p-learner-code>", line 1\nAssertionError: The return value cannot be written as JSON'));
    const widget = new PythonTaskAssistantWidget({ params }, {});

    await widget.generateExpectations();

    expect(widget.output.textContent).toContain('cannot be written as JSON');
    expect(widget.confirmGenerate.hidden).toBe(true);
    expect(widget.generate.disabled).toBe(false);
    widget.remove();
  });

  it.each([
    ['assistantUnsupportedRunner', (p) => { p.pythonRunner = 'brython'; }],
    ['assistantMissingSolution', (p) => { p.gradingSettings.targetCode = ' '; }],
    ['assistantUnsupportedGrading', (p) => { p.gradingSettings.gradingMethod = 'multipleChoice'; }],
    ['assistantInvalidFunction', (p) => { p.gradingSettings.functionName = '1x'; }],
  ])('explains why generation is unavailable: %s', async (reason, configure) => {
    const params = functionParams();
    configure(params);
    const widget = new PythonTaskAssistantWidget({ params }, {});

    await widget.generateExpectations();

    expect(widget.output.textContent).toContain(reason);
    expect(run).not.toHaveBeenCalled();
    widget.remove();
  });

  it('discards the preview when the form changes before confirming', async () => {
    const params = functionParams();
    run.mockImplementation(async (client) => {
      client.options.onOutput('__H5P_EXPECTED__:9\n');
      return { stopped: false };
    });
    const replaceParameters = vi.fn();
    H5PEditor.findField.mockReturnValue({ replaceParameters });
    const scope = document.createElement('div');
    scope.innerHTML = '<input>';
    const widget = new PythonTaskAssistantWidget({ params, ready: vi.fn() }, {});
    widget.appendTo({ get: () => scope });

    await widget.generateExpectations();
    params.gradingSettings.targetCode = 'def summe(werte): return 0';
    widget.confirmGenerate.click();

    expect(replaceParameters).not.toHaveBeenCalled();
    widget.remove();
  });
});
