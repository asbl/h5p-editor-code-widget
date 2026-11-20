/** Expand H5P's asynchronously opened groups before moving keyboard focus. */
async function reveal(root) {
  const groups = [];
  for (let node = root; node; node = node.parentElement) {
    if (node.matches?.('.group:not(.expanded)')) groups.unshift(node);
  }
  for (const group of groups) {
    const title = group.querySelector(':scope > .title');
    if (!title) continue;
    await new Promise((resolve) => {
      const done = () => {
        observer.disconnect();
        clearTimeout(timer);
        resolve();
      };
      const observer = new MutationObserver(() => {
        if (group.classList.contains('expanded')) done();
      });
      observer.observe(group, { attributes: true, attributeFilter: ['class'] });
      const timer = setTimeout(done, 1000);
      title.click();
    });
  }
}

/** Navigate H5P widgets, falling back to markup for opaque ShowWhen fields. */
function locateDiagnostic(parent, path) {
  const parts = path.split('/');
  let widget = parent;
  while (parts.length) {
    widget = widget.getDiagnosticWidget?.() || widget;
    const children = [];
    if (widget.forEachChild) widget.forEachChild((child) => children.push(child));
    else children.push(...(widget.children || []));
    const part = parts[0];
    const next = /^\d+$/.test(part) ? children[Number(part)]
      : children.find((child) => child.field?.name === part) || H5PEditor.findField(part, widget);
    if (!next) break;
    widget = next;
    parts.shift();
  }
  widget = widget.getDiagnosticWidget?.() || widget;
  let root = widget.parentDiv || widget.$group?.get(0) || widget.$item?.get(0)
    || widget.$container?.get(0) || widget.$content?.get(0);
  if (!root) return null;
  // Stock ShowWhen exposes its parent container, not its private child widget.
  // Narrow that scope before looking for list rows or the input to focus.
  if (widget.field?.name) {
    const selector = `.field-name-${widget.field.name}`;
    if (!root.matches(selector)) root = root.querySelector(selector) || root;
  }
  for (const part of parts) {
    const next = /^\d+$/.test(part)
      ? root.querySelector('.h5p-ul')?.children[Number(part)]
      : root.querySelector(`.field-name-${part}`);
    if (!next) return null;
    root = next;
  }
  return { widget, root, direct: !parts.length };
}

/** Mark the destination without expanding groups or moving keyboard focus. */
export function markDiagnostic(parent, path, text) {
  const destination = locateDiagnostic(parent, path);
  if (!destination) return () => {};
  const { root } = destination;
  const message = document.createElement('p');
  message.id = `codewidget-diagnostic-${H5P.createUUID()}`;
  message.className = 'codewidget-diagnostic';
  message.textContent = text;
  root.append(message);
  const input = root.querySelector('input:not([type="hidden"]), textarea, select, [contenteditable="true"]');
  const previousInvalid = input?.getAttribute('aria-invalid');
  if (input) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', `${input.getAttribute('aria-describedby') || ''} ${message.id}`.trim());
  }
  return () => {
    message.remove();
    const currentInput = input || root.querySelector('input:not([type="hidden"]), textarea, select, [contenteditable="true"]');
    if (currentInput) {
      const ids = (currentInput.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== message.id);
      if (ids.length) currentInput.setAttribute('aria-describedby', ids.join(' '));
      else currentInput.removeAttribute('aria-describedby');
      if (previousInvalid == null) currentInput.removeAttribute('aria-invalid');
      else currentInput.setAttribute('aria-invalid', previousInvalid);
    }
  };
}

/** Open the field for a diagnostic and move keyboard focus to its location. */
export async function focusDiagnostic(parent, path, position) {
  const destination = locateDiagnostic(parent, path);
  if (!destination) return false;
  const { widget, root, direct } = destination;
  await reveal(root);
  // Expanding groups cannot reveal a field disabled by ShowWhen rules.
  if (!root.isConnected) return false;
  for (let node = root; node; node = node.parentElement) {
    const style = window.getComputedStyle(node);
    if (node.hidden || style.display === 'none' || style.visibility === 'hidden') return false;
  }
  if (typeof widget.focus === 'function' && direct) {
    await widget.focus(position);
  }
  else {
    const input = root.matches('input, textarea, select, [contenteditable="true"]') ? root
      : root.querySelector('input:not([type="hidden"]), textarea, select, [contenteditable="true"], button');
    if (input) {
      input.focus();
      if (position && typeof input.setSelectionRange === 'function') {
        const lines = input.value.split('\n');
        const offset = lines.slice(0, position.line - 1).join('\n').length
          + (position.line > 1 ? 1 : 0) + position.column - 1;
        input.setSelectionRange(offset, offset);
      }
    }
    else {
      root.tabIndex = -1;
      root.focus();
    }
  }
  root.scrollIntoView?.({ block: 'nearest' });
  return true;
}
