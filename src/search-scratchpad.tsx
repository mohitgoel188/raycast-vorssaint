import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";

import { runActionById } from "./lib/actions";
import { readScratchpad } from "./lib/scratchpad";

export default function SearchScratchpad() {
  const { data, isLoading } = usePromise(() => readScratchpad(), [], {
    onError: (error) => void showFailureToast(error, { title: "Could not read the Scratchpad" }),
  });
  const pads = data?.pads ?? [];

  return (
    <List isLoading={isLoading} isShowingDetail searchBarPlaceholder="Search Scratchpad pads">
      {!isLoading && pads.length === 0 && <List.EmptyView icon={Icon.Document} title="The Scratchpad is empty" />}
      {pads.map((pad) => (
        <List.Item
          key={pad.id}
          title={pad.name}
          subtitle={pad.id === data?.selectedID ? "current" : undefined}
          keywords={pad.text.split(/\s+/).slice(0, 200)}
          detail={<List.Item.Detail markdown={pad.text || "_Empty pad_"} />}
          actions={
            <ActionPanel>
              <Action.Paste title="Paste Pad Text" content={pad.text} />
              <Action.CopyToClipboard title="Copy Pad Text" content={pad.text} />
              <Action
                title="Open Scratchpad in Vorssaint"
                icon={Icon.AppWindow}
                onAction={() => runActionById("scratchpad")}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
