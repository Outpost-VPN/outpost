import { indentWithTab } from "@codemirror/commands";
import { json, jsonParseLinter } from "@codemirror/lang-json";
import { yaml } from "@codemirror/lang-yaml";
import { indentUnit } from "@codemirror/language";
import { linter, lintGutter, type Diagnostic } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import YAML from "yaml";

function yamlDiagnostics(view: EditorView): Diagnostic[] {
  const text = view.state.doc.toString();
  const parsed = YAML.parseDocument(text, { prettyErrors: false });
  const size = view.state.doc.length;
  return [...parsed.errors, ...parsed.warnings].map((issue) => {
    const range = issue.pos ?? [0, 0];
    const from = Math.max(0, Math.min(range[0] ?? 0, size));
    const to = Math.max(from, Math.min(range[1] ?? from + 1, size));
    return {
      from,
      to,
      severity: parsed.errors.includes(issue as never) ? "error" : "warning",
      message: issue.message,
    };
  });
}

export function createCodeEditor(options: {
  parent: HTMLElement;
  doc: string;
  syntax: "json" | "yaml";
  ariaLabel: string;
  onChange: (next: string) => void;
}): EditorView {
  const update = EditorView.updateListener.of((transaction) => {
    if (!transaction.docChanged) return;
    options.onChange(transaction.state.doc.toString());
  });
  const checker = options.syntax === "json" ? jsonParseLinter() : yamlDiagnostics;
  return new EditorView({
    doc: options.doc,
    parent: options.parent,
    extensions: [
      basicSetup,
      EditorState.tabSize.of(2),
      indentUnit.of("  "),
      keymap.of([indentWithTab]),
      options.syntax === "json" ? json() : yaml(),
      linter(checker, { delay: 180 }),
      lintGutter(),
      EditorView.contentAttributes.of({ "aria-label": options.ariaLabel }),
      update,
    ],
  });
}
