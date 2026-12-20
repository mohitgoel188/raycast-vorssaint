import { Action, ActionPanel, Alert, Color, confirmAlert, Icon, Keyboard, List, showToast, Toast } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import { useState } from "react";

import { FeatureGate } from "./components/feature-gate";
import { brewDo, brewInstalled, brewSearch, type BrewVerb } from "./lib/brew";

const VERB_TITLE: Record<BrewVerb, string> = { install: "Installing", uninstall: "Uninstalling", upgrade: "Upgrading" };

async function act(verb: BrewVerb, name: string, cask: boolean): Promise<boolean> {
  if (verb === "uninstall") {
    const ok = await confirmAlert({
      title: `Uninstall ${name}?`,
      message: cask ? "The app and its Homebrew records are removed." : "Formulae that depend on it may stop working.",
      primaryAction: { title: "Uninstall", style: Alert.ActionStyle.Destructive },
    });
    if (!ok) return false;
  }
  const toast = await showToast({ style: Toast.Style.Animated, title: `${VERB_TITLE[verb]} ${name}…` });
  try {
    await brewDo(verb, name, cask);
    toast.style = Toast.Style.Success;
    toast.title = `${name}: ${verb} done`;
    return true;
  } catch (error) {
    toast.style = Toast.Style.Failure;
    toast.title = `${name}: ${verb} failed`;
    toast.message = (error as Error).message.split("\n").slice(-3).join(" ");
    return false;
  }
}

function Homebrew() {
  const [query, setQuery] = useState("");
  const installed = usePromise(brewInstalled, [], {
    onError: (error) => void showFailureToast(error, { title: "Could not read Homebrew" }),
  });
  const search = usePromise(brewSearch, [query], {
    onError: (error) => void showFailureToast(error, { title: "Search failed" }),
  });
  const packages = installed.data ?? [];
  const installedKeys = new Set(packages.map((p) => `${p.cask}:${p.name}`));
  const q = query.trim().toLowerCase();
  const matchesQuery = packages.filter(
    (p) => !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
  );
  const results = (search.data ?? []).filter((r) => !installedKeys.has(`${r.cask}:${r.name}`));
  const refresh = () => {
    installed.revalidate();
    search.revalidate();
  };

  return (
    <List
      isLoading={installed.isLoading || search.isLoading}
      filtering={false}
      onSearchTextChange={setQuery}
      throttle
      searchBarPlaceholder="Filter installed, or type 2+ letters to search Homebrew"
    >
      <List.Section title="Installed" subtitle={`${matchesQuery.length}`}>
        {matchesQuery.map((p) => (
          <List.Item
            key={`${p.cask}:${p.name}`}
            icon={p.cask ? Icon.AppWindow : Icon.Terminal}
            title={p.name}
            subtitle={p.description}
            accessories={[
              ...(p.outdated ? [{ tag: { value: "outdated", color: Color.Orange } }] : []),
              { text: p.version },
              { tag: p.cask ? "cask" : "formula" },
            ]}
            actions={
              <ActionPanel>
                {p.outdated && (
                  <Action
                    title="Upgrade"
                    icon={Icon.Download}
                    onAction={async () => (await act("upgrade", p.name, p.cask)) && refresh()}
                  />
                )}
                <Action
                  title="Uninstall"
                  icon={Icon.Trash}
                  style={Action.Style.Destructive}
                  shortcut={Keyboard.Shortcut.Common.Remove}
                  onAction={async () => (await act("uninstall", p.name, p.cask)) && refresh()}
                />
                <Action.OpenInBrowser
                  title="Open on Homebrew Website"
                  url={`https://formulae.brew.sh/${p.cask ? "cask" : "formula"}/${encodeURIComponent(p.name)}`}
                />
                <Action.CopyToClipboard title="Copy Name" content={p.name} />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
      <List.Section title="Available" subtitle={q.length >= 2 ? `${results.length}` : undefined}>
        {results.map((r) => (
          <List.Item
            key={`${r.cask}:${r.name}`}
            icon={Icon.PlusCircle}
            title={r.name}
            accessories={[{ tag: r.cask ? "cask" : "formula" }]}
            actions={
              <ActionPanel>
                <Action
                  title="Install"
                  icon={Icon.Download}
                  onAction={async () => (await act("install", r.name, r.cask)) && refresh()}
                />
                <Action.OpenInBrowser
                  title="Open on Homebrew Website"
                  url={`https://formulae.brew.sh/${r.cask ? "cask" : "formula"}/${encodeURIComponent(r.name)}`}
                />
              </ActionPanel>
            }
          />
        ))}
      </List.Section>
    </List>
  );
}

export default function HomebrewCommand() {
  return (
    <FeatureGate features={["homebrew"]}>
      <Homebrew />
    </FeatureGate>
  );
}
