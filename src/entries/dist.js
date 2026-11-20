import PythonTaskAssistantWidget from '../scripts/python-task-assistant-widget';
import SqlTaskAssistantWidget from '../scripts/sql-task-assistant-widget';
import CodeWidget from '../scripts/h5peditor-code-widget';
import PythonQuestionShowWhen from '../scripts/pythonquestion-show-when';
import '../styles/h5peditor-code-widget.css';
import CodeWidgetContainer from '../scripts/codewidget-container';

H5PEditor.CodeWidgetContainer = CodeWidgetContainer;
H5PEditor.widgets.codeWidget = CodeWidget;
H5PEditor.widgets.pythonQuestionShowWhen = PythonQuestionShowWhen;

H5PEditor.widgets.pythonTaskAssistant = PythonTaskAssistantWidget;
H5PEditor.widgets.sqlTaskAssistant = SqlTaskAssistantWidget;
