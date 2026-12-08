import { focusDiagnostic, markDiagnostic } from './services/diagnostic-navigation';
import {
  applyGeneratedExpectations, applyParsonsOrderGroups, createPythonTaskTemplate, expectedValueCode, inspectPythonTask,
  interchangeableBlocks, jsonErrorPosition, outputToExpectedLines, parseExpectedValue, pythonErrorPosition,
  referenceCheckCode, testCasesNeedingExpectation,
} from './services/python-task-assistant';
import { getAlgorithmConstraintHarness } from '../../../H5P.PythonQuestion-6.0/src/scripts/services/python-algorithm-constraints';
import { decode } from 'he';
import { normalizePythonQuestionConfig, buildPythonRuntimeOptions } from '../../../H5P.PythonQuestion-6.0/src/scripts/services/python-question-config';
import PyodideWorkerClient from '../../../H5P.PythonQuestion-6.0/src/scripts/runtime/services/pyodide-worker-client';

/**
 * Author-only controls; the optional text field carries no learner-facing state.
 * The shared Python worker and checker sources are bundled into this editor
 * library, so the editor does not need the PythonQuestion player to be loaded.
 */
export default class PythonTaskAssistantWidget {
  constructor(parent, field) {
    this.parent = parent;
    this.field = field;
    this.node = document.createElement('fieldset');
    this.node.className = 'field python-task-assistant';
    const title = document.createElement('legend');
    title.textContent = field.label;
    const description = document.createElement('p');
    description.textContent = field.description;
    this.select = document.createElement('select');
    this.select.setAttribute('aria-label', this.t('assistantTemplate'));
    ['console', 'function', 'oop', 'graphics'].forEach((name) => {
      const option = document.createElement('option');
      option.value = name;
      option.textContent = this.t(`assistantTemplate_${name}`);
      this.select.append(option);
    });
    this.apply = this.button('assistantApply', () => this.previewTemplate());
    this.confirm = this.button('assistantReplace', () => this.applyTemplate());
    this.confirm.hidden = true;
    this.cancel = this.button('assistantCancel', () => this.clearPreview());
    this.cancel.hidden = true;
    this.check = this.button('assistantCheck', () => this.checkTask());
    this.generate = this.button('assistantGenerate', () => this.generateExpectations());
    this.generate.title = this.t('assistantGenerateHelp');
    this.confirmGenerate = this.button('assistantGenerateConfirm', () => this.applyGenerated());
    this.confirmGenerate.hidden = true;
    this.stop = this.button('assistantStop', () => this.client?.stop());
    this.stop.hidden = true;
    this.output = document.createElement('div');
    this.output.setAttribute('aria-live', 'polite');
    this.node.append(title, description, this.select, this.apply, this.confirm, this.cancel, this.check, this.generate, this.confirmGenerate, this.stop, this.output);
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
    const scope = $wrapper.get(0);
    scope.append(this.node);
    if (this.scope === scope) return;
    this.unbindChanges();
    this.scope = scope;
    this.onFormChange = (event) => {
      if (!this.node.contains(event.target)) this.invalidateCheck();
    };
    scope.addEventListener('input', this.onFormChange);
    scope.addEventListener('change', this.onFormChange);
  }
  validate() {
    return true;
  }
  remove() {
    this.removed = true; this.unbindChanges(); this.client?.stop(); this.clearDiagnostics(); this.node.remove();
  }

  clearPreview() {
    this.pendingTemplate = null; this.pendingGenerated = null;
    this.confirm.hidden = this.cancel.hidden = this.confirmGenerate.hidden = true;
  }
  previewTemplate() {
    this.pendingTemplate = createPythonTaskTemplate(this.select.value);
    this.output.replaceChildren();
    const warning = document.createElement('p');
    warning.textContent = this.t('assistantReplaceWarning');
    const code = document.createElement('pre');
    code.textContent = `${this.pendingTemplate.editorSettings.instructions}\n\n${this.pendingTemplate.editorSettings.startingCode}`;
    this.output.append(warning, code);
    this.confirm.hidden = this.cancel.hidden = false;
  }

  applyTemplate() {
    if (!this.pendingTemplate || this.client) return;
    this.clearDiagnostics();
    this.checkedSnapshot = null;
    this.checkInvalidated = false;
    const params = this.parent.params;
    const preset = this.pendingTemplate;
    // Newly created H5P fields register ready callbacks. Run them only after
    // all replacement fields exist, so showWhen/list dependencies resolve.
    const readies = [];
    const previousReady = this.parent.ready;
    this.parent.ready = (callback) => readies.push(callback);
    try {
      // Replace only assignment settings. Keep learning pages and global runtime URLs.
      ['editorSettings', 'gradingSettings'].forEach((name) => {
        H5PEditor.findField(name, this.parent).replaceParameters(preset[name]);
      });
      const advanced = H5PEditor.findField('advancedOptions', this.parent);
      const merged = { ...params.advancedOptions, ...preset.advancedOptions };
      advanced.params = merged;
      advanced.setValue(advanced.field, merged);
      H5PEditor.removeChildren(advanced.children);
      advanced.$content.empty();
      H5PEditor.processSemanticsChunk(advanced.field.fields, merged, advanced.$content, advanced);
      ['contentType', 'pythonRunner'].forEach((name) => {
        const widget = H5PEditor.findField(name, this.parent);
        widget.$select.val(preset[name]).trigger('change');
      });
    }
    finally {
      this.parent.ready = previousReady;
    }
    readies.forEach((callback) => callback());
    this.clearPreview();
    this.output.textContent = this.t('assistantApplied');
  }

  unbindChanges() {
    this.scope?.removeEventListener('input', this.onFormChange);
    this.scope?.removeEventListener('change', this.onFormChange);
    this.scope = null;
  }

  invalidateCheck() {
    if (!this.checkedSnapshot || this.checkInvalidated || this.removed) return;
    this.checkInvalidated = true;
    this.client?.stop();
    this.clearDiagnostics();
    this.output.textContent = this.t('assistantStaleResults');
  }

  isCheckCurrent() {
    if (this.removed || this.checkInvalidated) return false;
    if (this.checkedSnapshot && JSON.stringify(this.parent.params) !== this.checkedSnapshot) {
      this.invalidateCheck();
      return false;
    }
    return true;
  }

  clearDiagnostics() {
    this.diagnostics?.reverse().forEach((clear) => clear());
    this.diagnostics = [];
  }

  diagnostic(text, path, position) {
    if (this.removed) return;
    const row = document.createElement('p');
    row.append(document.createTextNode(text));
    if (position) row.append(document.createTextNode(` (${this.t('assistantLine')} ${position.line}, ${this.t('assistantColumn')} ${position.column})`));
    if (path) {
      (this.diagnostics ||= []).push(markDiagnostic(this.parent, path, row.textContent));
    }
    if (path) row.append(this.button('assistantGoToField', async () => {
      if (!this.isCheckCurrent()) return;
      if (!await focusDiagnostic(this.parent, path, position)) {
        this.output.append(document.createTextNode(this.t('assistantFieldUnavailable')));
      }
    }));
    this.output.append(row);
  }

  /**
   * Explains why the reference solution cannot run in the isolated checker.
   * @param {object} params Content parameters snapshot.
   * @returns {string|undefined} Localization key, or undefined if execution is supported.
   */
  unsupportedReason(params) {
    const grading = params.gradingSettings || {};
    if (params.pythonRunner !== 'pyodide') return 'assistantUnsupportedRunner';
    if (params.editorSettings?.preCode || params.editorSettings?.postCode) return 'assistantUnsupportedPrePost';
    if (params.editorSettings?.sourceFiles?.length || params.editorSettings?.options?.sourceFiles?.length
      || params.pyodideOptions?.sourceFiles?.length) return 'assistantUnsupportedFiles';
    if (params.pyodideOptions?.packages?.length || (Array.isArray(params.pyodideOptions) && params.pyodideOptions.length)) return 'assistantUnsupportedPackages';
    if (/\b(?:turtle|pygame|p5|miniworlds|tkinter|guizero|js)\b/.test(grading.targetCode)) return 'assistantUnsupportedGraphics';
    return undefined;
  }

  /**
   * Runs the reference solution for every test case with an empty expected
   * value and shows the generated values as a preview. Nothing is written to
   * the form until the author confirms.
   */
  async generateExpectations() {
    if (this.client) return;
    this.clearDiagnostics();
    this.clearPreview();
    this.output.replaceChildren();
    this.checkInvalidated = false;
    this.checkedSnapshot = JSON.stringify(this.parent.params);
    const params = JSON.parse(this.checkedSnapshot);
    const grading = params.gradingSettings || {};
    const line = (text) => {
      if (this.removed) return;
      const element = document.createElement('p');
      element.textContent = text;
      this.output.append(element);
    };
    const isFunction = grading.gradingMethod === 'functionTests';
    if (!['ioTestCases', 'functionTests'].includes(grading.gradingMethod)) {
      line(this.t('assistantUnsupportedGrading'));
      return;
    }
    if (!grading.targetCode?.trim()) {
      line(this.t('assistantMissingSolution'));
      return;
    }
    if (isFunction && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(grading.functionName || '')) {
      line(this.t('assistantInvalidFunction'));
      return;
    }
    const unsupported = this.unsupportedReason(params);
    if (unsupported) {
      line(this.t(unsupported));
      return;
    }
    const indexes = testCasesNeedingExpectation(params);
    if (!indexes.length) {
      line(this.t('assistantNothingToGenerate'));
      return;
    }
    const runtimeOptions = buildPythonRuntimeOptions(normalizePythonQuestionConfig(params), {});
    this.check.disabled = this.generate.disabled = this.apply.disabled = this.select.disabled = true;
    this.stop.hidden = false;
    line(this.t('assistantChecking'));
    const generated = new Map();
    let currentIndex = 0;
    try {
      for (const index of indexes) {
        currentIndex = index;
        const testCase = grading.testCases[index];
        let output = '';
        let inputIndex = 0;
        this.client = new PyodideWorkerClient({
          executionLimit: runtimeOptions.executionLimit || 10000,
          onOutput: (text) => {
            output += text;
          },
          onInput: async () => {
            if (inputIndex >= (testCase.inputs || []).length) throw new Error(this.t('assistantMissingInput'));
            const value = testCase.inputs[inputIndex++];
            return decode(String(value?.input ?? value ?? ''));
          },
        });
        let code = grading.targetCode;
        if (isFunction) {
          try {
            code = expectedValueCode(params, testCase);
          }
          catch {
            const argumentIndex = (testCase.arguments || []).findIndex((arg) => jsonErrorPosition(arg?.argument ?? arg));
            const argument = (testCase.arguments || [])[argumentIndex];
            this.diagnostic(`${index + 1}: ${this.t('assistantInvalidJson')}`,
              argumentIndex < 0 ? '' : `gradingSettings/testCases/${index}/arguments/${argumentIndex}`,
              argumentIndex < 0 ? null : jsonErrorPosition(argument?.argument ?? argument));
            return;
          }
        }
        const result = await this.client.run(code, runtimeOptions);
        if (!this.isCheckCurrent()) return;
        if (result.stopped) {
          line(this.t('assistantStopped'));
          return;
        }
        if (isFunction) {
          const value = parseExpectedValue(output);
          if (value === null) throw new Error(this.t('assistantGenerateNoResult'));
          generated.set(index, value);
        }
        else {
          generated.set(index, outputToExpectedLines(output));
        }
      }
      this.output.replaceChildren();
      line(this.t('assistantGeneratedPreview'));
      const list = document.createElement('ul');
      generated.forEach((value, index) => {
        const item = document.createElement('li');
        const label = Array.isArray(value) ? value.join(' / ') : value;
        item.textContent = `${index + 1}: ${label === '' ? '∅' : label}`;
        list.append(item);
      });
      this.output.append(list);
      this.pendingGenerated = generated;
      this.confirmGenerate.hidden = this.cancel.hidden = false;
    }
    catch (error) {
      if (!this.isCheckCurrent()) return;
      const message = String(error.message || error);
      this.diagnostic(`${currentIndex + 1}: ${message}`, 'gradingSettings/targetCode', pythonErrorPosition(message, grading.targetCode));
    }
    finally {
      this.client = null;
      this.check.disabled = this.generate.disabled = this.apply.disabled = this.select.disabled = false;
      this.stop.hidden = true;
    }
  }

  /** Writes the previewed expectations into the grading form. */
  applyGenerated() {
    if (!this.pendingGenerated || this.client || !this.isCheckCurrent()) return;
    const generated = this.pendingGenerated;
    const grading = applyGeneratedExpectations(this.parent.params.gradingSettings, generated);
    this.clearDiagnostics();
    // Same ready-callback handling as applyTemplate: new fields register
    // callbacks that must run after the whole replacement exists.
    const readies = [];
    const previousReady = this.parent.ready;
    this.parent.ready = (callback) => readies.push(callback);
    try {
      H5PEditor.findField('gradingSettings', this.parent).replaceParameters(grading);
    }
    finally {
      this.parent.ready = previousReady;
    }
    readies.forEach((callback) => callback());
    this.checkedSnapshot = null;
    this.clearPreview();
    this.output.textContent = this.t('assistantGenerated');
  }

  /**
   * Writes the block labels for detected interchangeable Parsons lines into the
   * grading form, so learners may swap those lines without losing points.
   * @param {Array<object>} blocks Detected blocks as `{ start, end }`.
   * @returns {void}
   */
  applyOrderGroups(blocks) {
    if (this.client || !this.isCheckCurrent()) return;
    const grading = applyParsonsOrderGroups(this.parent.params.gradingSettings, blocks);
    this.clearDiagnostics();
    const readies = [];
    const previousReady = this.parent.ready;
    this.parent.ready = (callback) => readies.push(callback);
    try {
      H5PEditor.findField('gradingSettings', this.parent).replaceParameters(grading);
    }
    finally {
      this.parent.ready = previousReady;
    }
    readies.forEach((callback) => callback());
    this.checkedSnapshot = null;
    this.output.textContent = this.t('assistantOrderGroupsApplied');
  }

  async checkTask() {
    this.clearDiagnostics();
    this.clearPreview();
    this.output.replaceChildren();
    this.checkInvalidated = false;
    this.checkedSnapshot = JSON.stringify(this.parent.params);
    const params = JSON.parse(this.checkedSnapshot);
    const issues = inspectPythonTask(params);
    const line = (text) => {
      if (this.removed) return;
      const element = document.createElement('p');
      element.textContent = text;
      this.output.append(element);
    };
    issues.forEach((issue) => this.diagnostic(`${issue.index === null ? '' : `${issue.index + 1}: `}${this.t(issue.key)}`, issue.path, issue.position));
    const grading = params.gradingSettings || {};
    const interchangeable = grading.gradingMethod === 'parsons'
      ? interchangeableBlocks(grading.parsons?.lines || [])
      : [];
    if (interchangeable.length) {
      this.output.append(this.button('assistantApplyOrderGroups', () => this.applyOrderGroups(interchangeable)));
    }
    const runtimeOptions = buildPythonRuntimeOptions(normalizePythonQuestionConfig(params), {});
    if (!['ioTestCases', 'functionTests'].includes(grading.gradingMethod)
      || !grading.targetCode?.trim() || issues.length) {
      if (!issues.length) line(this.t('assistantUnsupportedGrading'));
      return;
    }
    const unsupported = this.unsupportedReason(params);
    if (unsupported) {
      line(this.t(unsupported));
      return;
    }
    this.check.disabled = this.generate.disabled = this.apply.disabled = this.select.disabled = true;
    this.stop.hidden = false;
    line(this.t('assistantChecking'));
    let currentIndex = 0;
    try {
      for (const [index, testCase] of grading.testCases.entries()) {
        currentIndex = index;
        let output = '';
        let inputIndex = 0;
        this.client = new PyodideWorkerClient({
          executionLimit: runtimeOptions.executionLimit || 10000,
          onOutput: (text) => {
            output += text;
          },
          onInput: async () => {
            if (inputIndex >= (testCase.inputs || []).length) throw new Error(this.t('assistantMissingInput'));
            const value = testCase.inputs[inputIndex++];
            return decode(String(value?.input ?? value ?? ''));
          },
        });
        let code = referenceCheckCode(params, testCase);
        if (grading.gradingMethod === 'functionTests') {
          const harness = getAlgorithmConstraintHarness(grading.targetCode,
            grading.algorithmConstraints || {}, grading.functionName);
          // The harness defines __h5p_result, which must pass before the
          // reference code can be accepted as a valid solution. Keep the source
          // first so Python traceback lines match the author's editor.
          code = `${code}\n${harness.code}\nassert __h5p_result['passed'], str(__h5p_result['violations'])`;
        }
        const result = await this.client.run(code, runtimeOptions);
        if (!this.isCheckCurrent()) return;
        if (result.stopped) {
          line(this.t('assistantStopped')); break;
        }
        const normalize = (value) => decode(String(value)).replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map((part) => part.trim());
        const actual = output ? normalize(output) : [];
        const expected = (testCase.outputs || []).flatMap((value) => normalize(value?.output ?? value));
        const passed = grading.gradingMethod === 'functionTests' || JSON.stringify(actual) === JSON.stringify(expected);
        this.diagnostic(`${index + 1}: ${this.t(passed ? 'assistantReferencePassed' : 'assistantReferenceFailed')}`, passed ? '' : `gradingSettings/testCases/${index}/outputs`);
      }
    }
    catch (error) {
      if (!this.isCheckCurrent()) return;
      const message = String(error.message || error);
      this.diagnostic(`${currentIndex + 1}: ${message}`, 'gradingSettings/targetCode', pythonErrorPosition(message, grading.targetCode));
    }
    finally {
      this.client = null;
      this.check.disabled = this.generate.disabled = this.apply.disabled = this.select.disabled = false;
      this.stop.hidden = true;
    }
  }
}
