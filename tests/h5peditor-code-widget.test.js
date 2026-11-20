import { beforeEach, describe, expect, it, vi } from 'vitest';

import CodeWidget from '../src/scripts/h5peditor-code-widget.js';

let constructorCalls;

beforeEach(() => {
  constructorCalls = [];

  globalThis.H5PEditor.CodeWidgetContainer = class {
    constructor(wrapper, options) {
      this.wrapper = wrapper;
      this.options = options;
      this.setup = vi.fn();
      constructorCalls.push(this);
    }
  };
});

function buildField(overrides = {}) {
  return {
    label: 'Code',
    description: 'Enter your code',
    optional: false,
    options: [{}],
    ...overrides,
  };
}

describe('CodeWidget construction', () => {
  it('builds the label and wrapper DOM', () => {
    const field = buildField();
    const widget = new CodeWidget(null, field, 'print(1)', vi.fn());

    expect(widget.header.textContent).toBe('Code');
    expect(widget.wrapper.className).toBe('ace_editor_wrapper');
    expect(widget.parentDiv.classList.contains('h5peditor-codewidget-field')).toBe(true);
  });

  it('defaults language to python and theme to light', () => {
    new CodeWidget(null, buildField(), '', vi.fn());

    expect(constructorCalls[0].options).toMatchObject({
      codingLanguage: 'python',
      theme: 'light',
      indentUnit: 4,
      tabSize: 4,
      hasButtons: false,
      hasConsole: false,
    });
  });

  it('passes language, showAlways and theme from field options through', () => {
    const field = buildField({ options: [{ language: 'sql', showAlways: true, theme: 'dark' }] });
    new CodeWidget(null, field, '', vi.fn());

    expect(constructorCalls[0].options).toMatchObject({
      codingLanguage: 'sql',
      showAlways: true,
      theme: 'dark',
    });
  });

  it('passes explicit indentation options from field options through', () => {
    const field = buildField({ options: [{ language: 'sql', indentUnit: 3, tabSize: 6 }] });
    new CodeWidget(null, field, '', vi.fn());

    expect(constructorCalls[0].options).toMatchObject({
      indentUnit: 3,
      tabSize: 6,
    });
  });

  it('passes the initial params as code', () => {
    new CodeWidget(null, buildField(), 'initial code', vi.fn());

    expect(constructorCalls[0].options.code).toBe('initial code');
  });
});

describe('CodeWidget onChangeCallback', () => {
  it('updates params and forwards the value to setValue', () => {
    const setValue = vi.fn();
    const field = buildField();
    const widget = new CodeWidget(null, field, '', setValue);

    constructorCalls[0].options.onChangeCallback('new code');

    expect(widget.params).toBe('new code');
    expect(setValue).toHaveBeenCalledWith(field, 'new code');
  });
});

describe('CodeWidget optional show/hide toggle', () => {
  it('renders a translated "show editor" button and hides the wrapper when optional and not shown always', () => {
    const field = buildField({ optional: true, options: [{}] });
    const widget = new CodeWidget(null, field, '', vi.fn());

    expect(globalThis.H5PEditor.t).toHaveBeenCalledWith('H5PEditor.CodeWidget', 'showEditor');
    const button = widget.parentDiv.querySelector('.show-widget-button');
    expect(button).not.toBeNull();
    expect(widget.wrapper.style.display).toBe('none');
  });

  it('reveals the wrapper and hides the button on click', () => {
    const field = buildField({ optional: true, options: [{}] });
    const widget = new CodeWidget(null, field, '', vi.fn());
    const button = widget.parentDiv.querySelector('.show-widget-button');

    button.click();

    expect(widget.wrapper.style.display).toBe('block');
    expect(button.hidden).toBe(true);
  });

  it('does not render a button when the field is optional but showAlways is set', () => {
    const field = buildField({ optional: true, options: [{ showAlways: true }] });
    const widget = new CodeWidget(null, field, '', vi.fn());

    expect(widget.parentDiv.querySelector('.show-widget-button')).toBeNull();
    expect(widget.wrapper.style.display).not.toBe('none');
  });

  it('does not render a button when the field is required', () => {
    const field = buildField({ optional: false, options: [{}] });
    const widget = new CodeWidget(null, field, '', vi.fn());

    expect(widget.parentDiv.querySelector('.show-widget-button')).toBeNull();
  });
});

describe('CodeWidget#validate', () => {
  it('rejects an empty value on a required field', () => {
    const widget = new CodeWidget(null, buildField({ optional: false }), '', vi.fn());

    expect(widget.validate()).toBe(false);
  });

  it('accepts a non-empty value on a required field', () => {
    const widget = new CodeWidget(null, buildField({ optional: false }), 'print(1)', vi.fn());

    expect(widget.validate()).toBe(true);
  });

  it('accepts an empty value on an optional field', () => {
    const widget = new CodeWidget(null, buildField({ optional: true }), '', vi.fn());

    expect(widget.validate()).toBe(true);
  });

  it('reflects values written through onChangeCallback', () => {
    const widget = new CodeWidget(null, buildField({ optional: false }), '', vi.fn());

    constructorCalls[0].options.onChangeCallback('print(1)');

    expect(widget.validate()).toBe(true);
  });
});

describe('CodeWidget#appendTo', () => {
  it('appends once and sets up asynchronously without a fixed delay', async () => {
    const widget = new CodeWidget(null, buildField(), '', vi.fn());
    const container = document.createElement('div');
    const $wrapper = { get: () => container };

    widget.appendTo($wrapper);

    expect(container.contains(widget.parentDiv)).toBe(true);
    expect(widget.parentDiv.querySelector('.description').textContent).toBe('Enter your code');
    expect(constructorCalls[0].setup).not.toHaveBeenCalled();

    widget.appendTo($wrapper);
    await widget.starting;

    expect(constructorCalls[0].setup).toHaveBeenCalledTimes(1);
  });
});

describe('CodeWidget#remove', () => {
  it('removes the field from the DOM', () => {
    const widget = new CodeWidget(null, buildField(), '', vi.fn());
    const container = document.createElement('div');
    container.appendChild(widget.parentDiv);

    widget.remove();

    expect(container.contains(widget.parentDiv)).toBe(false);
  });
});


describe('CodeWidget lifecycle and accessibility', () => {
  it('loads optional fields only when opened and never submits the host form', async () => {
    const widget = new CodeWidget(null, buildField({ optional: true }), 'print(1)', vi.fn());
    const form = document.createElement('form');
    document.body.append(form);
    const submit = vi.fn((event) => event.preventDefault());
    form.addEventListener('submit', submit);
    constructorCalls[0].setup.mockImplementation(() => {
      const input = document.createElement('textarea');
      widget.wrapper.append(input);
    });
    widget.appendTo({ get: () => form });
    expect(widget.starting).toBeUndefined();
    widget.showButton.click();
    await widget.starting;
    const input = widget.wrapper.querySelector('textarea');
    expect(submit).not.toHaveBeenCalled();
    expect(widget.showButton.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-labelledby')).toBe(widget.header.id);
    expect(input.getAttribute('aria-describedby')).toBe(widget.description.id);
    expect(document.activeElement).toBe(input);
    widget.remove(); form.remove();
  });

  it('preserves code after a failed load and retries with a fresh container', async () => {
    const widget = new CodeWidget(null, buildField(), 'print(42)', vi.fn());
    const first = constructorCalls[0];
    first.destroy = vi.fn();
    first.setup.mockRejectedValue(new Error('CDN unavailable'));
    widget.appendTo({ get: () => document.createElement('div') });
    await widget.starting;
    expect(first.destroy).toHaveBeenCalledOnce();
    expect(widget.retry.hidden).toBe(false);
    expect(widget.status.textContent).toContain('editorLoadFailed');
    widget.retry.click();
    widget.retry.click();
    await widget.starting;
    expect(constructorCalls).toHaveLength(2);
    expect(constructorCalls[1].options.code).toBe('print(42)');
    expect(widget.ready).toBe(true);
    expect(widget.retry.hidden).toBe(true);
  });

  it('does not start when removed before setup begins', async () => {
    const widget = new CodeWidget(null, buildField(), '', vi.fn());
    const container = constructorCalls[0];
    container.destroy = vi.fn();
    widget.appendTo({ get: () => document.createElement('div') });
    widget.remove(); widget.remove();
    await widget.starting;
    expect(container.setup).not.toHaveBeenCalled();
    expect(container.destroy).toHaveBeenCalledOnce();
  });

  it('disposes resources created by an in-flight setup after removal', async () => {
    const widget = new CodeWidget(null, buildField(), '', vi.fn());
    const container = constructorCalls[0];
    container.destroy = vi.fn();
    let complete;
    container.setup.mockReturnValue(new Promise((resolve) => { complete = resolve; }));
    widget.appendTo({ get: () => document.createElement('div') });
    await Promise.resolve();
    widget.remove(); complete();
    await widget.starting;
    expect(container.destroy).toHaveBeenCalledTimes(2);
    expect(widget.ready).not.toBe(true);
  });
});
