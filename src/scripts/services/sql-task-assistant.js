import { checkQueryConstraints, hasQueryConstraints, normalizeQueryConstraints } from '../../../../H5P.SQLQuestion-5.17/src/scripts/services/sql-query-constraints';

// The hint list holds plain texts (semantics: list of text fields).
const hint = (text) => text;

const templates = {
  select: {
    databaseSettings: { select_db: 'from_defaults', selectDatabase: 'world' },
    editorSettings: {
      instructions: 'Zeige Name und Einwohnerzahl aller Länder in Europa. Das Land mit den meisten Einwohnern soll zuerst stehen.\n\nTabelle: `world(name, continent, area, population, gdp, capital, tld)`',
      startingCode: 'SELECT ...',
      editorMode: 'code',
    },
    gradingSettings: {
      gradingMethod: 'bySolution',
      solution: 'SELECT name, population\nFROM world\nWHERE continent = \'Europe\'\nORDER BY population DESC',
      comparisonOptions: { rowOrder: 'strict', columnComparison: 'exact', ignoreCase: false, numericTolerance: 0 },
      queryConstraints: { requiredKeywords: 'WHERE, ORDER BY', forbiddenKeywords: '', forbidSubqueries: false, forbidSelectStar: true },
      partialCredit: false,
      testCases: [{
        name: 'Zusätzliches Land',
        learningGoal: 'Bedingung statt festem Ergebnis',
        failureHint: 'Die Abfrage muss für beliebige Daten funktionieren. Filtere mit WHERE, statt Länder aufzuzählen.',
        weight: 1,
        hidden: false,
        setupSql: 'INSERT INTO world (name, continent, area, population, gdp, capital, tld) VALUES (\'Testland\', \'Europe\', 1000, 999999999, 1, \'Testhausen\', \'.tt\');',
      }],
    },
    hintSettings: {
      enableHints: true,
      hints: [
        hint('Welche Spalten sollen angezeigt werden? Sie stehen hinter `SELECT`.'),
        hint('Mit `WHERE continent = ...` wählst du Zeilen aus, mit `ORDER BY` sortierst du sie.'),
        hint('`SELECT name, population FROM world WHERE continent = \'Europe\' ORDER BY ...` – wie sortierst du absteigend?'),
      ],
    },
  },
  aggregate: {
    databaseSettings: { select_db: 'from_defaults', selectDatabase: 'world' },
    editorSettings: {
      instructions: 'Bestimme für jeden Kontinent die Anzahl der Länder. Die Spalten dürfen beliebig benannt werden.\n\nTabelle: `world(name, continent, area, population, gdp, capital, tld)`',
      startingCode: 'SELECT ...',
      editorMode: 'code',
    },
    gradingSettings: {
      gradingMethod: 'bySolution',
      solution: 'SELECT continent, COUNT(*) AS anzahl\nFROM world\nGROUP BY continent',
      comparisonOptions: { rowOrder: 'ignore', columnComparison: 'ignoreNames', ignoreCase: false, numericTolerance: 0 },
      queryConstraints: { requiredKeywords: 'GROUP BY', forbiddenKeywords: '', forbidSubqueries: true, forbidSelectStar: false },
      partialCredit: false,
      testCases: [{
        name: 'Neuer Kontinent',
        learningGoal: 'Gruppieren',
        failureHint: 'Jede Gruppe soll einmal erscheinen, auch wenn sie neu ist. Nutze GROUP BY.',
        weight: 1,
        hidden: false,
        setupSql: 'INSERT INTO world (name, continent, area, population, gdp, capital, tld) VALUES (\'Atlantis\', \'Atlantik\', 10, 1, 1, \'Poseidonis\', \'.at\');',
      }],
    },
    hintSettings: {
      enableHints: true,
      hints: [
        hint('Du brauchst eine Aggregatfunktion, die Zeilen zählt.'),
        hint('`COUNT(*)` zählt Zeilen. Mit `GROUP BY` zählst du pro Gruppe.'),
      ],
    },
  },
  join: {
    databaseSettings: { select_db: 'from_defaults', selectDatabase: 'teachers' },
    editorSettings: {
      instructions: 'Zeige zu jeder Lehrkraft den Namen der Abteilung. Auch Lehrkräfte ohne Abteilung sollen in der Liste stehen.\n\nTabellen: `teacher(id, dept, name, phone, mobile)` und `dept(id, name)`',
      startingCode: 'SELECT ...',
      editorMode: 'code',
    },
    gradingSettings: {
      gradingMethod: 'bySolution',
      solution: 'SELECT teacher.name, dept.name AS abteilung\nFROM teacher\nLEFT JOIN dept ON teacher.dept = dept.id',
      comparisonOptions: { rowOrder: 'ignore', columnComparison: 'ignoreNames', ignoreCase: false, numericTolerance: 0 },
      queryConstraints: { requiredKeywords: 'JOIN', forbiddenKeywords: '', forbidSubqueries: false, forbidSelectStar: false },
      partialCredit: false,
      testCases: [{
        name: 'Weitere Lehrkräfte',
        learningGoal: 'Verbund mit fehlenden Partnern',
        failureHint: 'Lehrkräfte ohne Abteilung müssen erhalten bleiben. Welcher JOIN behält alle Zeilen der linken Tabelle?',
        weight: 1,
        hidden: false,
        setupSql: 'INSERT INTO dept VALUES (4, \'Music\'); INSERT INTO teacher VALUES (107, 4, \'Mozart\', \'9999\', NULL), (108, NULL, \'Ohnefach\', NULL, NULL);',
      }],
    },
    hintSettings: {
      enableHints: true,
      hints: [
        hint('Die Abteilungsnamen stehen in einer anderen Tabelle als die Lehrkräfte.'),
        hint('Verbinde beide Tabellen mit `JOIN ... ON teacher.dept = dept.id`.'),
        hint('Ein normaler `JOIN` verliert Lehrkräfte ohne Abteilung. Probiere `LEFT JOIN`.'),
      ],
    },
  },
};

/**
 * Returns an independent copy of an authored SQL task template.
 * @param {string} name Template name: select, aggregate or join.
 * @returns {object} Parameters for the content, ready to replace form sections.
 */
export function createSqlTaskTemplate(name) {
  if (!templates[name]) throw new Error('Unknown task template');
  return { contentType: 'ide_only', ...JSON.parse(JSON.stringify(templates[name])) };
}

export const SQL_TEMPLATE_NAMES = Object.keys(templates);

const hasText = (value) => String(value ?? '').trim() !== '';

/**
 * Structural checks of an SQL task. Messages are localization keys.
 * @param {object} params Content parameters.
 * @returns {Array<{key: string, index: (number|null), path: string, position: null, value?: string}>}
 *   Found problems with the form path they belong to.
 */
export function inspectSqlTask(params) {
  const issues = [];
  const add = (key, index = null, path = '', value) => issues.push({
    key, index, path, position: null, ...(value === undefined ? {} : { value }),
  });
  const grading = params.gradingSettings || {};
  const method = grading.gradingMethod;
  const database = params.databaseSettings || {};

  if (!hasText(params.editorSettings?.instructions)) add('assistantMissingInstructions', null, 'editorSettings/instructions');

  if (!method || method === 'please_choose') {
    add('assistantSqlNoGrading', null, 'gradingSettings/gradingMethod');
  }

  if (method === 'multipleChoice') {
    const choices = grading.multipleChoice?.choices || [];
    if (!choices.some((choice) => choice.correct === true)) add('assistantSqlNoCorrectChoice', null, 'gradingSettings/multipleChoice/choices');
  }

  if (method === 'bySolution') {
    const source = database.select_db;
    const databaseMissing = !source || source === 'please_choose'
      || (source === 'from_defaults' && !hasText(database.selectDatabase))
      || (source === 'from_repository' && !hasText(database.repositoryDatabase))
      || (source === 'from_file' && !(database.uploadType === 'sql_file' ? database.sqlFile : database.dbFile));
    if (databaseMissing) add('assistantSqlNoDatabase', null, 'databaseSettings/select_db');

    if (!hasText(grading.solution)) add('assistantMissingSolution', null, 'gradingSettings/solution');

    const tolerance = grading.comparisonOptions?.numericTolerance;
    if (tolerance !== undefined && tolerance !== null && tolerance !== '' && Number(tolerance) < 0) {
      add('assistantSqlInvalidTolerance', null, 'gradingSettings/comparisonOptions/numericTolerance');
    }

    const rules = normalizeQueryConstraints(grading.queryConstraints);
    rules.required.filter((keyword) => rules.forbidden.includes(keyword)).forEach((keyword) => {
      add('assistantSqlConflictingKeywords', null, 'gradingSettings/queryConstraints/requiredKeywords', keyword);
    });

    if (hasQueryConstraints(grading.queryConstraints) && hasText(grading.solution)) {
      const result = checkQueryConstraints(grading.solution, grading.queryConstraints, (key, replacements = {}) => replacements.value || key);
      if (!result.passed) add('assistantSqlSolutionBreaksRules', null, 'gradingSettings/solution', result.violations.join(', '));
    }

    const cases = grading.testCases || [];
    if (cases.length && cases.every((test) => test.hidden)) add('assistantAllHidden', null, 'gradingSettings/testCases');
    cases.forEach((test, index) => {
      const path = `gradingSettings/testCases/${index}`;
      if (test.weight !== undefined && (!Number.isInteger(Number(test.weight)) || Number(test.weight) < 1 || Number(test.weight) > 100)) {
        add('assistantInvalidWeight', index, `${path}/weight`);
      }
      if (!hasText(test.setupSql)) add('assistantSqlEmptySetup', index, `${path}/setupSql`);
    });
  }

  if (params.hintSettings?.enableHints === true && !(params.hintSettings.hints || []).some((entry) => hasText(entry?.hint ?? entry))) {
    add('assistantSqlHintsEmpty', null, 'hintSettings/hints');
  }
  if (params.workedExampleSettings?.enable === true && !hasText(params.workedExampleSettings.code)) {
    add('assistantSqlWorkedExampleEmpty', null, 'workedExampleSettings/code');
  }

  return issues;
}
