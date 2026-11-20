import { describe, expect, it, vi } from 'vitest';
import { focusDiagnostic, markDiagnostic } from '../src/scripts/services/diagnostic-navigation';

describe('diagnostic navigation', () => {
  it('unwraps conditional groups, opens the editor and passes a source location', async () => {
    const focus = vi.fn();
    const editor = { field: { name: 'targetCode' }, parentDiv: document.createElement('div'), focus };
    document.body.append(editor.parentDiv);
    const parent = { children: [{ field: { name: 'gradingSettings' },
      getDiagnosticWidget: () => ({ children: [editor] }) }] };
    expect(await focusDiagnostic(parent, 'gradingSettings/targetCode', { line: 3, column: 2 })).toBe(true);
    expect(focus).toHaveBeenCalledWith({ line: 3, column: 2 });
    editor.parentDiv.remove();
  });

  it('finds nested list inputs inside opaque ShowWhen fields and expands ancestors', async () => {
    const root = document.createElement('div');
    root.innerHTML = '<fieldset class="group"><div class="title"></div><div class="field-name-testCases"><ul class="h5p-ul"><li class="h5p-li"><div class="field-name-arguments"><ul class="h5p-ul"><li class="h5p-li"><input></li><li class="h5p-li"><input value="invalid"></li></ul></div></li></ul></div></fieldset>';
    document.body.append(root);
    const group = root.querySelector('.group');
    group.querySelector('.title').addEventListener('click', () => group.classList.add('expanded'));
    const parent = { children: [{ field: { name: 'gradingSettings' }, $container: { get: () => root } }] };
    const input = root.querySelectorAll('input')[1];
    expect(await focusDiagnostic(parent, 'gradingSettings/testCases/0/arguments/1', { line: 1, column: 3 })).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(2);
    expect(group.classList.contains('expanded')).toBe(true);
    root.remove();
  });

  it('reports a missing destination without throwing', async () => {
    expect(await focusDiagnostic({ children: [] }, 'gradingSettings/targetCode')).toBe(false);
  });
});


it('clears inline diagnostics while preserving the existing field description', () => {
  const root = document.createElement('div');
  root.innerHTML = '<input aria-describedby="original-help">';
  const parent = { children: [{ field: { name: 'value' }, $item: { get: () => root } }] };
  const clear = markDiagnostic(parent, 'value', 'Invalid JSON');
  const input = root.querySelector('input');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(root.textContent).toContain('Invalid JSON');
  expect(input.getAttribute('aria-describedby')).toContain('original-help');
  clear();
  expect(input.getAttribute('aria-invalid')).toBeNull();
  expect(input.getAttribute('aria-describedby')).toBe('original-help');
  expect(root.textContent).toBe('');
});


it('scopes stock ShowWhen to its own field instead of a neighbouring list/input', async () => {
  const group = document.createElement('div');
  group.innerHTML = '<div class="field-name-inputs"><ul class="h5p-ul"><li><input value="wrong"></li></ul></div><div class="field-name-arguments"><ul class="h5p-ul"><li><input value="correct argument"></li></ul></div><div class="field-name-expectedResult"><input value="correct result"></div>';
  document.body.append(group);
  const fields = ['arguments', 'expectedResult'].map((name) => ({ field: { name }, $container: { get: () => group } }));
  const parent = { children: fields };
  await focusDiagnostic(parent, 'arguments/0');
  expect(document.activeElement.value).toBe('correct argument');
  await focusDiagnostic(parent, 'expectedResult');
  expect(document.activeElement.value).toBe('correct result');
  group.remove();
});


it('rejects a ShowWhen-hidden destination without focusing it', async () => {
  const root = document.createElement('div');
  root.style.display = 'none';
  root.innerHTML = '<input>';
  document.body.append(root);
  const focus = vi.fn();
  const parent = { children: [{ field: { name: 'rules' }, parentDiv: root, focus }] };
  expect(await focusDiagnostic(parent, 'rules')).toBe(false);
  expect(focus).not.toHaveBeenCalled();
  root.remove();
});
