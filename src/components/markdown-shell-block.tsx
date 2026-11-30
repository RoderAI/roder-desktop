import { Check, MessageSquarePlus, Play } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CodeBlockCopyButton, type CustomRendererProps } from "streamdown";
import { dispatchComposerAppend } from "@/components/terminal/terminal-search-bar";
import { Button } from "@/components/ui/button";
import {
  isMarkdownShellLanguage,
  isRunnableMarkdownShellCode,
  type MarkdownShellCommand,
  type MarkdownShellResult,
} from "@/lib/markdown-shell-command";
import { previewShellPrefix } from "@/lib/markdown-shell-fences";

type ShellTarget = {
  cwd: string;
  run: (command: MarkdownShellCommand) => Promise<MarkdownShellResult>;
};

const MarkdownShellContext = createContext<ShellTarget | null>(null);
const maxOutputSnippetChars = 4000;

export function MarkdownShellProvider({ target, children }: { target: ShellTarget | null; children?: ReactNode }) {
  return <MarkdownShellContext value={target}>{children}</MarkdownShellContext>;
}

type RunState = { status: "idle" | "running" } | { status: "finished"; result: MarkdownShellResult };

export function formatMarkdownShellBlockForChat({
  language,
  code,
  result,
}: {
  language: string;
  code: string;
  result?: MarkdownShellResult | null;
}): string {
  const trimmedCode = code.trimEnd();
  if (!trimmedCode) {
    return "";
  }
  const fence = trimmedCode.includes("```") ? "````" : "```";
  const parts = [`${fence}${language}\n${trimmedCode}\n${fence}`];

  if (result) {
    const combinedOutput = [result.stdout, result.stderr]
      .filter((chunk) => chunk.length > 0)
      .join(result.stdout && result.stderr && !result.stdout.endsWith("\n") ? "\n" : "")
      .trimEnd();
    if (result.error) {
      parts.push(`Error: ${result.error}`);
    } else if (result.exitCode !== null) {
      parts.push(`Exit status: ${result.exitCode}`);
    }
    if (combinedOutput) {
      const snippet =
        combinedOutput.length > maxOutputSnippetChars
          ? `…\n${combinedOutput.slice(-maxOutputSnippetChars)}`
          : combinedOutput;
      const outFence = snippet.includes("```") ? "````" : "```";
      parts.push(`${outFence}\n${snippet}\n${outFence}`);
    }
  }

  return parts.join("\n\n");
}

export function MarkdownShellBlock({ code, language: fenceLanguage, isIncomplete }: CustomRendererProps) {
  const target = useContext(MarkdownShellContext);
  const previewOnly = fenceLanguage.startsWith(previewShellPrefix);
  const language = previewOnly ? fenceLanguage.slice(previewShellPrefix.length) : fenceLanguage;
  const canRun =
    target && !previewOnly && !isIncomplete && isMarkdownShellLanguage(language) && isRunnableMarkdownShellCode(code);
  const [state, setState] = useState<RunState>({ status: "idle" });
  const [added, setAdded] = useState(false);
  const addedTimerRef = useRef<number | null>(null);
  const running = state.status === "running";

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) {
        window.clearTimeout(addedTimerRef.current);
      }
    };
  }, []);

  async function run() {
    if (!target || !canRun || !isMarkdownShellLanguage(language) || running) return;
    setState({ status: "running" });
    try {
      const result = await target.run({ cwd: target.cwd, language, code });
      setState({ status: "finished", result });
    } catch (error) {
      setState({
        status: "finished",
        result: {
          stdout: "",
          stderr: "",
          exitCode: null,
          error: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }

  function addToChat() {
    const snippet = formatMarkdownShellBlockForChat({
      language,
      code,
      result: state.status === "finished" ? state.result : null,
    });
    if (!snippet) return;
    if (dispatchComposerAppend(snippet)) {
      setAdded(true);
      if (addedTimerRef.current !== null) {
        window.clearTimeout(addedTimerRef.current);
      }
      addedTimerRef.current = window.setTimeout(() => {
        setAdded(false);
        addedTimerRef.current = null;
      }, 1500);
    }
  }

  return (
    <div className="min-w-0 overflow-hidden rounded-lg bg-muted/30" data-shell-block={language} dir="ltr">
      <div className="flex min-w-0 items-start gap-1 py-1 pl-3 pr-1">
        <pre
          aria-label={`${language} code`}
          className="min-w-0 flex-1 overflow-x-auto whitespace-pre py-1 font-mono text-[length:var(--font-size-code)] leading-4 font-normal"
        >
          <code>{code}</code>
        </pre>
        {!isIncomplete && (
          <Button
            type="button"
            variant="ghost"
            size="compact"
            className="h-6 shrink-0 gap-1 rounded-md px-2 text-sm text-muted-foreground hover:text-foreground [&_svg]:size-3"
            aria-label="Add to chat"
            title="Add command and output to chat"
            onClick={addToChat}
          >
            {added ? <Check aria-hidden="true" /> : <MessageSquarePlus aria-hidden="true" />}
            {added ? "Added" : "Add to chat"}
          </Button>
        )}
        <CodeBlockCopyButton
          code={code}
          className="grid size-6 shrink-0 place-items-center rounded-md p-0 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        />
        {canRun && (
          <Button
            type="button"
            variant="secondary"
            size="compact"
            className="h-6 shrink-0 gap-1 rounded-md px-2 text-sm [&_svg]:size-3"
            disabled={running}
            aria-label={`Run ${language} command`}
            title={`Run locally in ${target.cwd} with your permissions`}
            onClick={() => void run()}
          >
            <Play className="fill-current" aria-hidden="true" />
            Run
          </Button>
        )}
      </div>
      {running && (
        <p className="px-3 pb-2 text-sm text-muted-foreground" role="status">
          Running...
        </p>
      )}
      {state.status === "finished" && (
        <div className="border-t border-border px-3 py-2">
          <p className="text-sm text-muted-foreground" role="status">
            {state.result.error ??
              (state.result.exitCode === 0 ? "Finished" : `Exited with status ${state.result.exitCode}`)}
          </p>
          {(state.result.stdout || state.result.stderr) && (
            <pre className="max-h-52 overflow-auto font-mono text-sm font-normal" dir="ltr">
              {state.result.stdout}
              {state.result.stdout && state.result.stderr && !state.result.stdout.endsWith("\n") ? "\n" : ""}
              {state.result.stderr}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
