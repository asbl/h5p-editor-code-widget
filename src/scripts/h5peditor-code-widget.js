/** Class for H5P CodeWidget */
export default class CodeWidget {
  /**
   * @class
   * @param {object} parent Parent element in semantics.
   * @param {object} field Semantics field properties.
   * @param {object} params Parameters entered in editor form.
   * @param {function} setValue Callback to set parameters.
   */
  constructor(parent, field, params, setValue) {
    this.parent = parent;
    this.field = field;
    this.params = params;
    this.setValue = setValue;
    this.parentDiv = document.createElement('div');
    this.parentDiv.id = `h5p_codewidget_${H5P.createUUID()}`;
    this.parentDiv.classList.add('h5peditor-codewidget-field');
    // Let parent handle ready callbacks of children
    this.passReadies = true;
    // DOM
    this.$container = document.createElement('div');
    this.$container.className = 'h5peditor-codewidget';
    this.$container.append(this.parentDiv);
    this.header = document.createElement('div');
    this.header.className = 'h5peditor-label';
    this.header.textContent = this.field.label;
    this.header.id = `${this.parentDiv.id}-label`;
    this.parentDiv.append(this.header);
    this.wrapper = document.createElement('div');
    this.wrapper.id = `h5p_codewidget_wrapper_${H5P.createUUID()}`;
    this.wrapper.className = 'ace_editor_wrapper';
    this.parentDiv.append(this.wrapper);
    const codingLanguage = field.options?.[0]?.language ?? 'python';
    const showAlways = field.options?.[0]?.showAlways ?? false;
    const theme = field.options?.[0]?.theme ?? 'light';
    const indentUnit = field.options?.[0]?.indentUnit ?? (codingLanguage === 'python' ? 4 : null);
    const tabSize = field.options?.[0]?.tabSize ?? indentUnit;

    this.containerOptions = {
      code: this.params,
      hasButtons: false,
      hasConsole: false,
      codingLanguage: codingLanguage,
      showAlways: showAlways,
      theme: theme,
      indentUnit,
      tabSize,
      onChangeCallback: (code) => {
        if (this.removed) return;
        this.params = code;
        this.setValue(this.field, code);
      },
    };
    this.createContainer();
    this.description = document.createElement('div');
    this.description.id = `${this.parentDiv.id}-description`;
    this.description.textContent = field.description || '';
    this.description.className = 'description';
    this.status = document.createElement('div');
    this.status.setAttribute('role', 'status');
    this.retry = document.createElement('button');
    this.retry.type = 'button';
    this.retry.textContent = H5PEditor.t('H5PEditor.CodeWidget', 'retryEditor');
    this.retry.hidden = true;
    this.retry.addEventListener('click', () => {
      if (this.removed || this.starting) return;
      this.createContainer();
      this.startEditor(true);
    });
    this.parentDiv.append(this.description, this.status, this.retry);

    if (field.optional && !showAlways) {
      let showButton = document.createElement('button');
      this.showButton = showButton;
      showButton.type = 'button';
      showButton.setAttribute('aria-controls', this.wrapper.id);
      showButton.setAttribute('aria-expanded', 'false');
      showButton.className = 'show-widget-button';
      showButton.textContent = H5PEditor.t('H5PEditor.CodeWidget', 'showEditor');
      this.parentDiv.appendChild(showButton);

      showButton.addEventListener('click', () => {
        this.focus();
      });
      this.wrapper.style.display = 'none';
    }
  }

  /**
   * Append field to wrapper. Invoked by H5P core.
   * @param {H5P.jQuery} $wrapper Wrapper.
   */
  appendTo($wrapper) {
    if (this.removed) return;
    $wrapper.get(0).appendChild(this.parentDiv);
    if (this.wrapper.style.display !== 'none') this.startEditor();
  }

  /** Create a fresh container after a failed setup. */
  createContainer() {
    this.codeContainer = new H5PEditor.CodeWidgetContainer(this.wrapper, {
      ...this.containerOptions, code: this.params,
    });
    this.showButton?.setAttribute('aria-controls', this.wrapper.id);
  }

  /** Start once, catching both synchronous and asynchronous setup failures. */
  startEditor(focus = false) {
    if (this.removed) return Promise.resolve();
    this.focusRequested ||= focus;
    if (this.ready) {
      if (this.focusRequested) this.focusEditor();
      return Promise.resolve();
    }
    if (this.starting) return this.starting;
    const container = this.codeContainer;
    this.retry.hidden = true;
    this.status.textContent = H5PEditor.t('H5PEditor.CodeWidget', 'loadingEditor');
    this.wrapper.setAttribute('aria-busy', 'true');
    this.starting = Promise.resolve().then(async () => {
      if (this.removed) return;
      await container.setup();
      if (this.removed) {
        container.destroy?.();
        return;
      }
      this.ready = true;
      this.status.textContent = '';
      const input = this.wrapper.querySelector('.cm-content, textarea, [contenteditable="true"]');
      input?.setAttribute('aria-labelledby', this.header.id);
      const diagnostics = [...this.parentDiv.querySelectorAll('.codewidget-diagnostic')].map((message) => message.id);
      input?.setAttribute('aria-describedby', [this.description.id, ...diagnostics].join(' '));
      if (diagnostics.length) input?.setAttribute('aria-invalid', 'true');
      input?.setAttribute('aria-required', String(!this.field.optional));
      if (this.focusRequested) this.focusEditor();
    }).catch(() => {
      container.destroy?.();
      this.wrapper.replaceChildren();
      if (!this.removed) {
        this.status.textContent = H5PEditor.t('H5PEditor.CodeWidget', 'editorLoadFailed');
        this.retry.hidden = false;
        if (this.focusRequested) this.retry.focus();
      }
    }).finally(() => {
      this.wrapper.removeAttribute('aria-busy');
      this.starting = null;
    });
    return this.starting;
  }

  /** Reveal the editor and optionally select a diagnostic line/column. */
  focus(position) {
    if (this.removed) return;
    this.position = position;
    this.wrapper.style.display = 'block';
    this.showButton?.setAttribute('aria-expanded', 'true');
    if (this.showButton) this.showButton.hidden = true;
    return this.startEditor(true);
  }

  /** Focus the mounted editor, retaining CodeMirror selection semantics. */
  focusEditor() {
    this.focusRequested = false;
    const manager = this.codeContainer.getEditorManager?.();
    const view = manager?.getActiveEditorInstance?.()?.editorView;
    if (view && this.position?.line) {
      const line = view.state.doc.line(Math.max(1, Math.min(this.position.line, view.state.doc.lines)));
      const anchor = Math.min(line.to, line.from + Math.max(0, (this.position.column || 1) - 1));
      view.dispatch({ selection: { anchor }, scrollIntoView: true });
    }
    manager?.focus?.();
    if (!manager?.focus) this.wrapper.querySelector('.cm-content, textarea, [contenteditable="true"]')?.focus();
    this.wrapper.scrollIntoView?.({ block: 'nearest' });
  }

  /**
   * Validate current values. Invoked by H5P core.
   * @returns {boolean} True, if current value is valid, else false.
   */
  validate() {
    if (!this.field.optional && !this.params) {
      return false;
    }
    return true;
  }

  /**
   * Remove self. Invoked by H5P core.
   */
  remove() {
    if (this.removed) return;
    this.removed = true;
    this.codeContainer.destroy?.();
    this.parentDiv.remove();
  }
}
