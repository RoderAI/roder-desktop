import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { LinkOpenerProvider } from "@/components/markdown-link";
import { MarkdownShellProvider } from "@/components/markdown-shell-block";
import { MessageContent } from "@/components/message-content";
import { storybookShellTarget } from "./fixtures";

const meta = {
  title: "Desktop/Markdown",
  component: MessageContent,
  args: { isStreaming: false },
  argTypes: { text: { control: "text" } },
  decorators: [
    (Story) => (
      <div className="mx-auto max-w-3xl">
        <MarkdownShellProvider target={storybookShellTarget}>
          <Story />
        </MarkdownShellProvider>
      </div>
    ),
  ],
} satisfies Meta<typeof MessageContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ShellCodeBlock: Story = {
  args: {
    text: ["```sh", 'open "$HOME/Applications/Roder 0.1.17 Local.app"', "```"].join("\n"),
  },
};

function LinksExample({ text }: { text: string }) {
  const [opened, setOpened] = useState<string | null>(null);
  return (
    <LinkOpenerProvider openInSideBrowser={setOpened}>
      <MessageContent text={text} />
      <p className="mt-3 text-sm text-muted-foreground" role="status">
        {opened ? `Opened in side browser: ${opened}` : "Click a link, or right-click for more options."}
      </p>
    </LinkOpenerProvider>
  );
}

export const Links: Story = {
  args: {
    text: "Open the [Sidecar in Storybook](http://127.0.0.1:6006/?path=/story/desktop-unified-picker--sidecar), or email [the team](mailto:team@example.com).",
  },
  render: (args) => <LinksExample text={args.text} />,
};

export const BashCodeBlock: Story = {
  args: {
    text: ["```bash", "# Start the desktop UI catalog", "pnpm install --frozen-lockfile", "pnpm storybook", "```"].join(
      "\n",
    ),
  },
};
