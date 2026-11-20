import { describe, expect, it, vi } from 'vitest';
import SqlTaskAssistantWidget from '../src/scripts/sql-task-assistant-widget';

function createWidget(params) {
  return new SqlTaskAssistantWidget({ params, ready: vi.fn() }, { label: 'Assistent', description: 'Beschreibung' });
}

describe('SqlTaskAssistantWidget', () => {
  it('offers every template and previews without changing the form', () => {
    const params = { editorSettings: { startingCode: 'old' } };
    const widget = createWidget(params);

    expect([...widget.select.options].map((option) => option.value)).toEqual(['select', 'aggregate', 'join']);

    widget.select.value = 'join';
    widget.previewTemplate();

    expect(widget.confirm.hidden).toBe(false);
    expect(widget.output.textContent).toContain('assistantSqlReplaceWarning');
    expect(widget.output.textContent).toContain('LEFT JOIN');
    expect(params.editorSettings.startingCode).toBe('old');

    widget.cancel.click();
    expect(widget.confirm.hidden).toBe(true);
    widget.remove();
  });

  it('replaces the assignment sections but not the learning pages', () => {
    const parent = { params: { contents: [{ text: 'Keep me' }] }, ready: vi.fn() };
    const originalReady = parent.ready;
    const ready = vi.fn();
    const replaced = {};
    H5PEditor.findField.mockImplementation((name) => {
      if (name === 'contentType') {
        return { $select: { val: (value) => { replaced.contentType = value; return { trigger: vi.fn() }; } } };
      }
      return { replaceParameters: (value) => { replaced[name] = value; parent.ready(ready); } };
    });
    const widget = new SqlTaskAssistantWidget(parent, { label: 'A' });
    widget.select.value = 'aggregate';
    widget.previewTemplate();

    widget.applyTemplate();

    expect(Object.keys(replaced).sort()).toEqual(['contentType', 'databaseSettings', 'editorSettings', 'gradingSettings', 'hintSettings']);
    expect(replaced.gradingSettings.solution).toContain('GROUP BY');
    expect(replaced.contentType).toBe('ide_only');
    expect(parent.params.contents).toEqual([{ text: 'Keep me' }]);
    expect(parent.ready).toBe(originalReady);
    expect(ready).toHaveBeenCalledTimes(4);
    expect(widget.confirm.hidden).toBe(true);
    widget.remove();
  });

  it('lists found problems with a link to the field, or confirms a clean task', () => {
    const params = { editorSettings: { instructions: '' } };
    const widget = createWidget(params);

    widget.checkTask();
    expect(widget.output.textContent).toContain('assistantMissingInstructions');
    expect(widget.output.textContent).toContain('assistantSqlNoGrading');
    expect(widget.output.querySelectorAll('button')).toHaveLength(2);

    widget.select.value = 'select';
    widget.previewTemplate();
    params.editorSettings = widget.pendingTemplate.editorSettings;
    params.gradingSettings = widget.pendingTemplate.gradingSettings;
    params.databaseSettings = widget.pendingTemplate.databaseSettings;
    widget.checkTask();

    expect(widget.output.textContent).toContain('assistantSqlCheckOk');
    widget.remove();
  });
});
