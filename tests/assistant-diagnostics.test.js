import { beforeEach, describe, expect, it, vi } from 'vitest';
import PythonTaskAssistantWidget from '../src/scripts/python-task-assistant-widget';
import { createPythonTaskTemplate } from '../src/scripts/services/python-task-assistant';

const { run, stop } = vi.hoisted(() => ({ run: vi.fn(), stop: vi.fn() }));
vi.mock('../../H5P.PythonQuestion-6.0/src/scripts/runtime/services/pyodide-worker-client', () => ({
  default: class { run(...args) { return run(...args); } stop() { stop(); } },
}));

beforeEach(() => { run.mockReset(); stop.mockReset(); });

describe('assistant diagnostics', () => {
  it('links syntax errors to the original reference line without harness offsets', async () => {
    const params = createPythonTaskTemplate('function');
    params.gradingSettings.targetCode = 'def summe(werte):\n    return 1/0';
    run.mockRejectedValue(new Error('File "<h5p-learner-code>", line 2\nZeroDivisionError: division by zero'));
    const focus = vi.fn();
    const target = { field: { name: 'targetCode' }, parentDiv: document.createElement('div'), focus };
    document.body.append(target.parentDiv);
    const parent = { params, children: [{ field: { name: 'gradingSettings' }, children: [target] }] };
    const widget = new PythonTaskAssistantWidget(parent, {});
    await widget.checkTask();
    expect(run.mock.calls[0][0].startsWith(params.gradingSettings.targetCode)).toBe(true);
    expect(widget.output.textContent).toContain('assistantLine');
    expect(widget.output.textContent).toContain('2');
    widget.output.querySelector('button').click();
    await Promise.resolve(); await Promise.resolve();
    expect(focus).toHaveBeenCalledWith({ line: 2, column: 1 });
    expect(target.parentDiv.querySelector('.codewidget-diagnostic')).not.toBeNull();
    widget.remove();
    expect(target.parentDiv.querySelector('.codewidget-diagnostic')).toBeNull();
    target.parentDiv.remove();
  });

  it.each([
    ['assistantUnsupportedRunner', (p) => { p.pythonRunner = 'brython'; }],
    ['assistantUnsupportedPrePost', (p) => { p.editorSettings.preCode = 'print(1)'; }],
    ['assistantUnsupportedFiles', (p) => { p.editorSettings.sourceFiles = [{}]; }],
    ['assistantUnsupportedPackages', (p) => { p.pyodideOptions = { packages: ['numpy'] }; }],
    ['assistantUnsupportedGraphics', (p) => { p.gradingSettings.targetCode = 'import turtle'; }],
  ])('explains why reference execution is unavailable: %s', async (reason, configure) => {
    const params = createPythonTaskTemplate('function'); configure(params);
    const widget = new PythonTaskAssistantWidget({ params }, {});
    await widget.checkTask();
    expect(widget.output.textContent).toContain(reason);
    expect(run).not.toHaveBeenCalled();
    widget.remove();
  });
});


describe('changes during and after reference checks', () => {
  it.each(['success', 'error'])('discards a stale worker %s after a programmatic edit', async (result) => {
    const params = createPythonTaskTemplate('function');
    let finish;
    run.mockImplementation(() => new Promise((resolve, reject) => { finish = result === 'success' ? () => resolve({ stopped: false }) : () => reject(new Error('old error')); }));
    const widget = new PythonTaskAssistantWidget({ params }, {});
    const checking = widget.checkTask();
    params.gradingSettings.targetCode = 'def summe(werte): return 99';
    finish();
    await checking;
    expect(widget.output.textContent).toContain('assistantStaleResults');
    expect(widget.output.textContent).not.toContain('assistantReferencePassed');
    expect(widget.output.textContent).not.toContain('old error');
    expect(run).toHaveBeenCalledTimes(1);
    expect(widget.check.disabled).toBe(false);
    widget.remove();
  });

  it('clears completed results and inline feedback on a form edit and permits a fresh check', async () => {
    run.mockResolvedValue({ stopped: false });
    const params = createPythonTaskTemplate('function');
    const scope = document.createElement('div');
    scope.innerHTML = '<input>';
    const widget = new PythonTaskAssistantWidget({ params }, {});
    widget.appendTo({ get: () => scope });
    await widget.checkTask();
    expect(widget.output.textContent).toContain('assistantReferencePassed');
    scope.querySelector('input').dispatchEvent(new Event('input', { bubbles: true }));
    expect(widget.output.textContent).toContain('assistantStaleResults');
    await widget.checkTask();
    expect(widget.output.textContent).toContain('assistantReferencePassed');
    widget.remove();
    scope.querySelector('input').dispatchEvent(new Event('change', { bubbles: true }));
    expect(widget.output.textContent).not.toContain('assistantStaleResults');
  });

  it('directs inactive rules to the visible grading selector', async () => {
    const params = createPythonTaskTemplate('console');
    params.gradingSettings.algorithmConstraints = { requireRecursion: true };
    const selectRoot = document.createElement('div');
    selectRoot.innerHTML = '<select><option>IO</option></select>';
    document.body.append(selectRoot);
    const parent = { params, children: [{ field: { name: 'gradingSettings' }, children: [
      { field: { name: 'gradingMethod' }, $item: { get: () => selectRoot } },
    ] }] };
    const widget = new PythonTaskAssistantWidget(parent, {});
    await widget.checkTask();
    widget.output.querySelector('button').click();
    await Promise.resolve(); await Promise.resolve();
    expect(document.activeElement).toBe(selectRoot.querySelector('select'));
    expect(run).not.toHaveBeenCalled();
    widget.remove(); selectRoot.remove();
  });
});


it('stops an active worker immediately when a sibling field is edited', async () => {
  let finish;
  run.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const params = createPythonTaskTemplate('function');
  const scope = document.createElement('div');
  scope.innerHTML = '<input>';
  const widget = new PythonTaskAssistantWidget({ params }, {});
  widget.appendTo({ get: () => scope });
  const checking = widget.checkTask();
  scope.querySelector('input').dispatchEvent(new Event('input', { bubbles: true }));
  expect(stop).toHaveBeenCalledTimes(1);
  expect(widget.output.textContent).toContain('assistantStaleResults');
  finish({ stopped: true });
  await checking;
  expect(widget.output.textContent).not.toContain('assistantStopped');
  expect(widget.check.disabled).toBe(false);
  widget.remove();
});
