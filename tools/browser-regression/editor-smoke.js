/* Exercises production CodeMirror and author widgets without a dev server. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve(__dirname, '../../../H5P.PythonQuestion-6.0')] }));
const root = path.resolve(__dirname, '../../../..');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('https://codewidget.test/**', (route) => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><html lang="de"><body><form id="editor"></form></body></html>',
    }));
    await page.goto('https://codewidget.test/');
    await page.evaluate(() => {
      window.H5P = { createUUID: () => crypto.randomUUID(), t: (key) => key };
      window.H5PEditor = { widgets: {}, t: (_library, key) => key, findField: () => false };
    });
    for (const library of ['H5P.LibCodeTools-6.0/dist/h5p-lib-code-tools', 'H5PEditor.CodeWidget-6.0/dist/h5p-editor-code-widget']) {
      await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'libraries', `${library}.js`), 'utf8') });
      await page.addStyleTag({ content: fs.readFileSync(path.join(root, 'libraries', `${library}.css`), 'utf8') });
    }
    const result = await page.evaluate(async () => {
      const form = document.querySelector('form');
      let submits = 0;
      form.addEventListener('submit', (event) => { event.preventDefault(); submits++; });
      const field = { name: 'targetCode', label: 'Musterlösung', description: 'Python-Code', optional: true, options: [{}] };
      const widget = new H5PEditor.widgets.codeWidget(null, field, 'def summe(werte):\n    return sum(werte)', () => {});
      widget.appendTo({ get: () => form });
      const lazy = !widget.wrapper.querySelector('.cm-editor');
      widget.showButton.click();
      await widget.starting;
      if (!widget.ready) throw new Error(widget.status.textContent);
      const content = widget.wrapper.querySelector('.cm-content');
      const accessible = content.getAttribute('aria-labelledby') === widget.header.id
        && content.getAttribute('aria-describedby') === widget.description.id
        && widget.showButton.getAttribute('aria-controls') === widget.wrapper.id;
      const focused = document.activeElement === content && submits === 0;
      const view = widget.codeContainer.getEditorManager().getActiveEditorInstance().editorView;
      const parent = { params: { editorSettings: { instructions: 'Test' }, pythonRunner: 'pyodide', gradingSettings: {
        gradingMethod: 'functionTests', functionName: 'summe', targetCode: 'def summe(werte):\n    return sum(werte)',
        testCases: [{ arguments: ['[1, bad]'], expectedResult: '3' }],
      } }, children: [{ field: { name: 'gradingSettings' }, children: [widget] }] };
      const assistant = new H5PEditor.widgets.pythonTaskAssistant(parent, {});
      assistant.appendTo({ get: () => form });
      await assistant.checkTask();
      const jsonLocation = assistant.output.textContent.includes('assistantLine') && assistant.output.querySelector('button') !== null;
      parent.params.gradingSettings.testCases[0].arguments = ['[1, 2]'];
      parent.params.gradingSettings.targetCode = 'def summe(werte):\n    return 1 / 0';
      await assistant.checkTask();
      const pythonLocation = assistant.output.textContent.includes('ZeroDivisionError')
        && assistant.output.textContent.includes('assistantLine')
        && widget.parentDiv.querySelector('.codewidget-diagnostic') !== null;
      assistant.output.querySelector('button')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const diagnosticSelection = view.state.doc.lineAt(view.state.selection.main.head).number === 2;
      await widget.focus({ line: 2, column: 5 });
      const selectedLine = view.state.doc.lineAt(view.state.selection.main.head).number;
      const selection = selectedLine === 2 && view.state.selection.main.head === view.state.doc.line(2).from + 4;
      // H5P.Text stores quotes as entities. Both JSON structures and literal
      // entity text must have exactly the same meaning as in the player.
      const grading = parent.params.gradingSettings;
      grading.functionName = 'identity';
      grading.targetCode = 'def identity(value):\n    return value';
      grading.testCases = [{ arguments: ['{&quot;name&quot;:&quot;Ada&quot;}'], expectedResult: '{&quot;name&quot;:&quot;Ada&quot;}' }];
      await assistant.checkTask();
      const encodedJson = assistant.output.textContent.includes('assistantReferencePassed')
        && !assistant.output.textContent.includes('assistantInvalidJson');
      const running = assistant.checkTask();
      grading.targetCode = 'def identity(value):\n    return 99';
      await running;
      const staleResultDiscarded = assistant.output.textContent.includes('assistantStaleResults')
        && !assistant.output.textContent.includes('assistantReferencePassed');
      grading.targetCode = 'def identity(value):\n    return value';
      await assistant.checkTask();
      const edit = document.createElement('input'); form.append(edit);
      edit.dispatchEvent(new Event('input', { bubbles: true }));
      const completedResultDiscarded = assistant.output.textContent.includes('assistantStaleResults');
      edit.remove();

      const selector = document.createElement('div');
      selector.innerHTML = '<select><option value="ioTestCases">IO</option><option value="functionTests">Function</option></select>';
      form.append(selector);
      parent.children[0].children.push({ field: { name: 'gradingMethod' }, $item: { get: () => selector } });
      grading.gradingMethod = 'ioTestCases';
      grading.testCases = [{ inputs: [], outputs: ['1'] }];
      grading.algorithmConstraints = { requireRecursion: true };
      await assistant.checkTask();
      assistant.output.querySelector('button')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const visibleRuleNavigation = document.activeElement === selector.querySelector('select')
        && assistant.output.textContent.includes('assistantInactiveConstraints');

      // A destination can become hidden after its diagnostic was created.
      grading.gradingMethod = 'functionTests';
      grading.algorithmConstraints = {};
      grading.testCases = [{ arguments: ['invalid'], expectedResult: '1' }];
      const argRoot = document.createElement('div');
      argRoot.innerHTML = '<div class="field-name-arguments"><ul class="h5p-ul"><li><input></li></ul></div>';
      form.append(argRoot);
      const testCase = { field: { name: 'testCase' }, children: [
        { field: { name: 'arguments' }, $container: { get: () => argRoot } },
      ] };
      parent.children[0].children.push({ field: { name: 'testCases' }, forEachChild: (callback) => callback(testCase) });
      await assistant.checkTask();
      argRoot.style.display = 'none';
      assistant.output.querySelector('button')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const hiddenDestinationExplained = assistant.output.textContent.includes('assistantFieldUnavailable');
      argRoot.remove(); selector.remove();
      assistant.remove(); widget.remove();
      const destroyed = view.destroyed && !form.querySelector('.cm-editor');

      const retryWidget = new H5PEditor.widgets.codeWidget(null, { ...field, optional: false }, 'print(42)', () => {});
      retryWidget.codeContainer.setup = async () => { throw new Error('simulated load failure'); };
      retryWidget.appendTo({ get: () => form });
      await retryWidget.starting;
      const failed = !retryWidget.retry.hidden && retryWidget.status.textContent === 'editorLoadFailed';
      retryWidget.retry.click();
      await retryWidget.starting;
      const retry = failed && retryWidget.ready && retryWidget.codeContainer.getCode().trim() === 'print(42)';
      if (!retry) throw new Error(JSON.stringify({ failed, ready: retryWidget.ready, code: retryWidget.codeContainer.getCode(), status: retryWidget.status.textContent }));
      retryWidget.remove();
      return { lazy, accessible, focused, selection, jsonLocation, pythonLocation, diagnosticSelection, encodedJson, staleResultDiscarded, completedResultDiscarded, visibleRuleNavigation, hiddenDestinationExplained, destroyed, retry };
    });
    Object.entries(result).forEach(([name, passed]) => assert.equal(passed, true, name));
    assert.deepEqual(errors, []);
    const report = { passed: true, checks: result };
    if (process.env.H5P_EDITOR_REPORT) fs.writeFileSync(process.env.H5P_EDITOR_REPORT, JSON.stringify(report, null, 2) + '\n');
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  }
  finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
