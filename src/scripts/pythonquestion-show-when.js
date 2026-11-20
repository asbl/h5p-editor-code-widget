/**
 *
 * @param field
 * @param equals
 */
function SelectHandler(field, equals) {
  this.satisfied = function () {
    const currentValue = field?.$select?.val ? field.$select.val() : field.value;

    if (Array.isArray(equals)) {
      return equals.includes(currentValue);
    }

    return currentValue === equals;
  };
}

/**
 *
 * @param field
 * @param equals
 */
function LibraryHandler(field, equals) {
  this.satisfied = function () {
    let value;

    if (field.currentLibrary !== undefined && field.params.library) {
      value = field.currentLibrary.split(' ')[0];
    }

    if (Array.isArray(equals)) {
      return equals.includes(value);
    }

    return value === equals;
  };
}

/**
 *
 * @param field
 * @param equals
 */
function BooleanHandler(field, equals) {
  this.satisfied = function () {
    return field.value === equals;
  };
}

/**
 *
 * @param field
 * @param equals
 */
function createFieldHandler(field, equals) {
  if (!field?.field?.type) {
    return undefined;
  }

  if (field.field.type === 'library') {
    return new LibraryHandler(field, equals);
  }

  if (field.field.type === 'select') {
    return new SelectHandler(field, equals);
  }

  if (field.field.type === 'boolean') {
    return new BooleanHandler(field, equals);
  }

  return undefined;
}

/**
 *
 * @param type
 */
function RuleHandler(type) {
  const TYPE_AND = 'and';
  const TYPE_OR = 'or';
  const handlers = [];

  type = type || TYPE_OR;

  this.add = function (handler) {
    handlers.push(handler);
  };

  this.rulesSatisfied = function () {
    for (let index = 0; index < handlers.length; index += 1) {
      const ruleHit = handlers[index].satisfied();

      if (ruleHit && type === TYPE_OR) {
        return true;
      }

      if (type === TYPE_AND && !ruleHit) {
        return false;
      }
    }

    return type === TYPE_AND;
  };
}

/**
 *
 * @param parent
 * @param field
 * @param params
 * @param setValue
 */
export default function PythonQuestionShowWhen(parent, field, params, setValue) {
  const self = this;

  self.field = field;
  self.passReadies = true;
  self.value = params;

  const $wrapper = H5PEditor.$('<div>', {
    class: 'field h5peditor-pythonquestion-show-when hidden'
  });
  let showing = false;
  let domListenersBound = false;
  const registeredRules = new Set();
  const config = self.field.showWhen;

  if (config === undefined) {
    throw new Error('You need to set the showWhen property in semantics.json when using the pythonQuestionShowWhen widget');
  }

  const ruleHandler = new RuleHandler(config.type);

  const updateVisibility = () => {
    const rulesSatisfied = ruleHandler.rulesSatisfied();
    showing = rulesSatisfied;

    if (config.detach) {
      if (!self.$container) {
        return;
      }

      if (rulesSatisfied) {
        if (!$wrapper.parent().length) {
          $wrapper.appendTo(self.$container);
        }
      }
      else {
        $wrapper.detach();
      }
    }
    else {
      $wrapper.toggleClass('hidden', !rulesSatisfied);
    }

    if (config.nullWhenHidden && !rulesSatisfied) {
      setValue(self.field, undefined);
    }
  };

  const bindDomFallbackListeners = () => {
    if (domListenersBound) {
      return;
    }

    const $scope = self.$container?.closest('.h5peditor-list-item, .h5peditor-group, .field') || H5PEditor.$(document.body);

    config.rules.forEach((rule) => {
      if (typeof rule.field !== 'string' || rule.field.includes('/')) {
        return;
      }

      const select = $scope.find(`.field-name-${rule.field} select`).get(0);
      if (select) {
        select.addEventListener('change', updateVisibility);
        domListenersBound = true;
      }
    });
  };

  const registerRule = (rule, index, attempt = 0) => {
    if (registeredRules.has(index)) {
      return;
    }

    const targetField = H5PEditor.findField(rule.field, parent);
    if (!targetField || !Array.isArray(targetField.changes)) {
      if (attempt < 25) {
        setTimeout(() => registerRule(rule, index, attempt + 1), 0);
      }
      return;
    }

    const handler = createFieldHandler(targetField, rule.equals);
    if (handler === undefined) {
      return;
    }

    ruleHandler.add(handler);
    targetField.changes.push(updateVisibility);
    registeredRules.add(index);
    updateVisibility();
  };

  for (let index = 0; index < config.rules.length; index += 1) {
    registerRule(config.rules[index], index);
  }

  const widgetName = config.widget || field.type;
  let fieldInstance = new H5PEditor.widgets[widgetName](parent, field, params, setValue);
  fieldInstance.appendTo($wrapper);

  if (typeof fieldInstance.change === 'function') {
    self.change = function (callback) {
      fieldInstance.change(callback);
    };
  }

  self.appendTo = function ($container) {
    self.$container = $container;

    if (!config.detach || showing) {
      $wrapper.appendTo($container);
    }

    bindDomFallbackListeners();
    updateVisibility();
  };

  self.getDiagnosticWidget = () => fieldInstance;

  self.validate = function () {
    return showing ? fieldInstance.validate() : true;
  };

  self.replaceParameters = function (value) {
    fieldInstance.remove?.();
    $wrapper.empty();
    self.value = value;
    setValue(field, value);
    fieldInstance = new H5PEditor.widgets[widgetName](parent, field, value, setValue);
    fieldInstance.appendTo($wrapper);
    updateVisibility();
  };

  self.remove = function () {
    fieldInstance.remove?.();
    $wrapper.remove();
  };
}