import { basicSetup } from 'codemirror';
import { indentWithTab } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { javascript } from '@codemirror/lang-javascript';
import { EditorState, Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { MOD_ENTER, UI } from './strings';

export type EditorStateKind = 'idle' | 'running' | 'ok' | 'error';

export interface ScriptEditorOptions {
  onRun: () => void;
}

const highlightStyle = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.modifier], color: 'var(--cm-keyword)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--cm-string)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom, tags.constant(tags.name)], color: 'var(--cm-number)' },
  { tag: [tags.comment, tags.meta], color: 'var(--cm-comment)', fontStyle: 'italic' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.labelName], color: 'var(--cm-function)' },
  { tag: [tags.typeName, tags.className, tags.namespace, tags.standard(tags.name)], color: 'var(--cm-type)' },
  { tag: [tags.propertyName, tags.attributeName], color: 'var(--cm-property)' },
  { tag: [tags.operator, tags.operatorKeyword, tags.punctuation, tags.bracket], color: 'var(--cm-operator)' },
  { tag: [tags.definition(tags.variableName), tags.variableName], color: 'var(--cm-variable)' },
  { tag: tags.variableName, color: 'var(--cm-variable)' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '700' },
]);

const studioTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: 'var(--cm-text)',
      backgroundColor: 'var(--cm-bg)',
      fontSize: '12.5px',
    },
    '.cm-scroller': {
      overflow: 'auto',
      fontFamily: "ui-monospace, 'SFMono-Regular', 'Cascadia Code', Menlo, Consolas, monospace",
      lineHeight: '1.65',
    },
    '.cm-content': { padding: '12px 0 20px', caretColor: 'var(--cm-caret)' },
    '.cm-line': { padding: '0 12px 0 6px' },
    '.cm-gutters': {
      backgroundColor: 'var(--cm-bg)',
      color: 'var(--cm-gutter)',
      border: 'none',
      paddingLeft: '4px',
    },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 10px', minWidth: '34px' },
    '.cm-activeLine': { backgroundColor: 'var(--cm-active-line)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--cm-active-gutter)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'var(--cm-selection) !important',
    },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--cm-caret)', borderLeftWidth: '2px' },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'var(--accent-a18)',
      outline: '1px solid var(--accent-a45)',
      color: 'inherit',
    },
    '.cm-foldGutter .cm-gutterElement': { color: 'var(--cm-gutter)', cursor: 'pointer' },
    '.cm-foldPlaceholder': {
      backgroundColor: 'var(--cm-tooltip-bg)',
      border: '1px solid var(--cm-tooltip-border)',
      color: 'var(--cm-text)',
    },
    '.cm-tooltip': {
      backgroundColor: 'var(--cm-tooltip-bg)',
      border: '1px solid var(--cm-tooltip-border)',
      color: 'var(--cm-text)',
    },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: 'var(--accent-a22)',
      color: 'var(--cm-tooltip-selected)',
    },
    '.cm-panels': { backgroundColor: 'var(--cm-panel-bg)', color: 'var(--cm-text)' },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--cm-tooltip-border)' },
    '.cm-searchMatch': { backgroundColor: 'var(--warn-a22)' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--warn-a40)' },
  },
);

const PLAY_ICON =
  '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>';

/** CodeMirror-backed TypeScript builder editor with run controls and inline errors. */
export class ScriptEditor {
  private readonly view: EditorView;
  private readonly runButton: HTMLButtonElement;
  private readonly statusBar: HTMLElement;
  private readonly statusText: HTMLElement;
  private readonly errorBox: HTMLElement;
  private readonly sourceLabel: HTMLElement;
  private readonly onRun: () => void;

  constructor(container: HTMLElement, options: ScriptEditorOptions) {
    this.onRun = options.onRun;
    const shortcut = MOD_ENTER;
    container.innerHTML = `
      <section class="editor-panel">
        <header class="panel-head editor-head">
          <div class="panel-title-block">
            <span class="panel-eyebrow">${UI.editor.eyebrow}</span>
            <h2 class="panel-title">${UI.editor.title}</h2>
          </div>
          <button class="run-button" type="button" title="${UI.editor.run.title(shortcut)}">
            ${PLAY_ICON}<span>${UI.editor.run.label}</span><kbd>${shortcut}</kbd>
          </button>
        </header>
        <div class="editor-body"><div class="editor-host"></div></div>
        <div class="editor-error" hidden></div>
        <footer class="editor-footer">
          <span class="editor-status" data-state="idle">
            <span class="status-dot"></span><span class="status-text">${UI.editor.status.ready}</span>
          </span>
          <span class="source-name">${UI.editor.sourceFallback}</span>
        </footer>
      </section>`;

    this.runButton = container.querySelector('.run-button') as HTMLButtonElement;
    this.statusBar = container.querySelector('.editor-status') as HTMLElement;
    this.statusText = container.querySelector('.status-text') as HTMLElement;
    this.errorBox = container.querySelector('.editor-error') as HTMLElement;
    this.sourceLabel = container.querySelector('.source-name') as HTMLElement;
    this.runButton.addEventListener('click', () => this.onRun());

    const host = container.querySelector('.editor-host') as HTMLElement;
    this.view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: '',
        extensions: [
          basicSetup,
          javascript({ typescript: true }),
          syntaxHighlighting(highlightStyle),
          studioTheme,
          EditorView.lineWrapping,
          // Highest precedence so defaultKeymap's Mod-Enter (insert blank line) cannot shadow Run.
          Prec.highest(
            keymap.of([
              {
                key: 'Mod-Enter',
                run: () => {
                  this.onRun();
                  return true;
                },
              },
              indentWithTab,
            ]),
          ),
        ],
      }),
    });
  }

  getCode(): string {
    return this.view.state.doc.toString();
  }

  setCode(code: string): void {
    if (code === this.getCode()) return;
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: code } });
    this.view.scrollDOM.scrollTop = 0;
  }

  setSourceName(name: string): void {
    this.sourceLabel.textContent = name;
    this.sourceLabel.title = name;
  }

  setStatus(state: EditorStateKind, text: string, detail?: string): void {
    this.statusBar.dataset.state = state;
    this.statusText.textContent = text;
    this.runButton.disabled = state === 'running';
    this.runButton.classList.toggle('is-running', state === 'running');
    if (detail) {
      this.errorBox.textContent = detail;
      this.errorBox.hidden = false;
    } else {
      this.errorBox.hidden = true;
      this.errorBox.textContent = '';
    }
  }

  focus(): void {
    this.view.focus();
  }

  destroy(): void {
    this.view.destroy();
  }
}
