import { basicSetup } from 'codemirror';
import { indentWithTab } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { javascript } from '@codemirror/lang-javascript';
import { EditorState, Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';

export type EditorStateKind = 'idle' | 'running' | 'ok' | 'error';

export interface ScriptEditorOptions {
  onRun: () => void;
}

const highlightStyle = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.modifier], color: '#c792ea' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: '#a5d68a' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom, tags.constant(tags.name)], color: '#f6a56f' },
  { tag: [tags.comment, tags.meta], color: '#667389', fontStyle: 'italic' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.labelName], color: '#7db7ff' },
  { tag: [tags.typeName, tags.className, tags.namespace, tags.standard(tags.name)], color: '#5fd7d0' },
  { tag: [tags.propertyName, tags.attributeName], color: '#d5deeb' },
  { tag: [tags.operator, tags.operatorKeyword, tags.punctuation, tags.bracket], color: '#9fb0c8' },
  { tag: [tags.definition(tags.variableName), tags.variableName], color: '#e8eef7' },
  { tag: tags.variableName, color: '#dbe4f0' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '700' },
]);

const studioTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: '#dfe6f0',
      backgroundColor: '#0f1218',
      fontSize: '12.5px',
    },
    '.cm-scroller': {
      overflow: 'auto',
      fontFamily: "ui-monospace, 'SFMono-Regular', 'Cascadia Code', Menlo, Consolas, monospace",
      lineHeight: '1.65',
    },
    '.cm-content': { padding: '12px 0 20px', caretColor: '#7cc4ff' },
    '.cm-line': { padding: '0 12px 0 6px' },
    '.cm-gutters': {
      backgroundColor: '#0f1218',
      color: '#445066',
      border: 'none',
      paddingLeft: '4px',
    },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 10px', minWidth: '34px' },
    '.cm-activeLine': { backgroundColor: 'rgba(122, 162, 224, 0.06)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#9db3d6' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'rgba(72, 138, 230, 0.3) !important',
    },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#7cc4ff', borderLeftWidth: '2px' },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'rgba(90, 169, 255, 0.18)',
      outline: '1px solid rgba(90, 169, 255, 0.45)',
      color: 'inherit',
    },
    '.cm-foldGutter .cm-gutterElement': { color: '#5a677d', cursor: 'pointer' },
    '.cm-foldPlaceholder': { backgroundColor: '#1b222e', border: '1px solid #2b3648', color: '#8ea2bf' },
    '.cm-tooltip': { backgroundColor: '#18202b', border: '1px solid #2a3546', color: '#dfe6f0' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: 'rgba(90, 169, 255, 0.22)',
      color: '#ffffff',
    },
    '.cm-panels': { backgroundColor: '#12161d', color: '#dfe6f0' },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid #222a37' },
    '.cm-searchMatch': { backgroundColor: 'rgba(255, 183, 77, 0.22)' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(255, 183, 77, 0.4)' },
  },
  { dark: true },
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
    const shortcut = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘↵' : 'Ctrl↵';
    container.innerHTML = `
      <section class="editor-panel">
        <header class="panel-head editor-head">
          <div class="panel-title-block">
            <span class="panel-eyebrow">Builder</span>
            <h2 class="panel-title">Script</h2>
          </div>
          <button class="run-button" type="button" title="Run script (${shortcut})">
            ${PLAY_ICON}<span>Run</span><kbd>${shortcut}</kbd>
          </button>
        </header>
        <div class="editor-body"><div class="editor-host"></div></div>
        <div class="editor-error" hidden></div>
        <footer class="editor-footer">
          <span class="editor-status" data-state="idle">
            <span class="status-dot"></span><span class="status-text">Ready</span>
          </span>
          <span class="source-name">builder.ts</span>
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
