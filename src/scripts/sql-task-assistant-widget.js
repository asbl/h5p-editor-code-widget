import { focusDiagnostic, markDiagnostic } from './services/diagnostic-navigation';
import { SQL_TEMPLATE_NAMES, createSqlTaskTemplate, inspectSqlTask } from './services/sql-task-assistant';

/**
 * Author-only controls for SQL tasks: start from an editable template or
 * check the task for common authoring mistakes. Nothing is stored in the
 * content parameters.
 */
export default class SqlTaskAssistantWidget {
  constructor(parent, field) {
    this.parent = parent;
    this.field = field;
    this.node = document.createElement('fieldset');
    this.node.className = 'field sql-task-assistant';
    const title = document.createElement('legend');
    title.textContent = field.label;
    const description = document.createElement('p');
    description.textContent = field.description;
    this.select = document.createElement('select');
    this.select.setAttribute('aria-label', this.t('assistantTemplate'));
    SQL_TEMPLATE_NAMES.forEach((name) => {
      const option = document.createElement('option');
      option.value = name;
      option.textContent = this.t(`assistantSqlTemplate_${name}`);
      this.select.append(option);
    });
    this.apply = this.button('assistantApply', () => this.previewTemplate());
    this.confirm = this.button('assistantReplace', () => this.applyTemplate());
    this.confirm.hidden = true;
    this.cancel = this.button('assistantCancel', () => this.clearPreview());
    this.cancel.hidden = true;
    this.check = this.button('assistantSqlCheck', () => this.checkTask());
    this.output = document.createElement('div');
    this.output.setAttribute('aria-live', 'polite');
    this.node.append(title, description, this.select, this.apply, this.confirm, this.cancel, this.check, this.output);
  }

  t(key) {
    return H5PEditor.t('H5PEditor.CodeWidget', key);
  }

  button(key, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = this.t(key);
    button.addEventListener('click', action);
    return button;
  }

  appendTo($wrapper) {
    $wrapper.get(0).append(this.node);
  }

  validate() {
    return true;
  }

  remove() {
    this.clearDiagnostics();
    this.node.remove();
  }

  clearPreview() {
    this.pendingTemplate = null;
    this.confirm.hidden = this.cancel.hidden = true;
  }

  clearDiagnostics() {
    this.diagnostics?.reverse().forEach((clear) => clear());
    this.diagnostics = [];
  }

  previewTemplate() {
    this.pendingTemplate = createSqlTaskTemplate(this.select.value);
    this.output.replaceChildren();
    const warning = document.createElement('p');
    warning.textContent = this.t('assistantSqlReplaceWarning');
    const code = document.createElement('pre');
    code.textContent = `${this.pendingTemplate.editorSettings.instructions}\n\n${this.pendingTemplate.gradingSettings.solution}`;
    this.output.append(warning, code);
    this.confirm.hidden = this.cancel.hidden = false;
  }

  applyTemplate() {
    if (!this.pendingTemplate) return;
    this.clearDiagnostics();
    const preset = this.pendingTemplate;
    // Newly created H5P fields register ready callbacks. Run them only after
    // all replacement fields exist, so showWhen/list dependencies resolve.
    const readies = [];
    const previousReady = this.parent.ready;
    this.parent.ready = (callback) => readies.push(callback);
    try {
      // Replace only the assignment. Learning pages and runtime URLs are kept.
      ['databaseSettings', 'editorSettings', 'gradingSettings', 'hintSettings'].forEach((name) => {
        H5PEditor.findField(name, this.parent).replaceParameters(preset[name]);
      });
      H5PEditor.findField('contentType', this.parent).$select.val(preset.contentType).trigger('change');
    }
    finally {
      this.parent.ready = previousReady;
    }
    readies.forEach((callback) => callback());
    this.clearPreview();
    this.output.textContent = this.t('assistantApplied');
  }

  diagnostic(text, path) {
    const row = document.createElement('p');
    row.append(document.createTextNode(text));
    if (path) {
      (this.diagnostics ||= []).push(markDiagnostic(this.parent, path, text));
      row.append(this.button('assistantGoToField', async () => {
        if (!await focusDiagnostic(this.parent, path, null)) {
          this.output.append(document.createTextNode(this.t('assistantFieldUnavailable')));
        }
      }));
    }
    this.output.append(row);
  }

  checkTask() {
    this.clearDiagnostics();
    this.clearPreview();
    this.output.replaceChildren();
    const issues = inspectSqlTask(JSON.parse(JSON.stringify(this.parent.params)));
    issues.forEach((issue) => {
      const prefix = issue.index === null ? '' : `${issue.index + 1}: `;
      const suffix = issue.value ? ` (${issue.value})` : '';
      this.diagnostic(`${prefix}${this.t(issue.key)}${suffix}`, issue.path);
    });
    if (!issues.length) {
      const done = document.createElement('p');
      done.textContent = this.t('assistantSqlCheckOk');
      this.output.append(done);
    }
  }
}
