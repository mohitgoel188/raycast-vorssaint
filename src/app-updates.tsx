import { Action, ActionPanel, Color, Icon, Keyboard, List, open, showToast, Toast } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";

import { FeatureGate } from "./components/feature-gate";
import { brewDo } from "./lib/brew";
import { masUpgrade, scanUpdates, type AppUpdate, type UpdateSource } from "./lib/updates";

const SOURCE: Record<UpdateSource, { title: string; color: Color }> = {
  brew: { title: "Homebrew", color: Color.Orange },
  mas: { title: "App Store", color: Color.Blue },
  sparkle: { title: "Developer Feed", color: Color.Purple },
};

async function install(update: AppUpdate): Promise<boolean> {
  if (update.source === "sparkle") {
    // The app's own updater verifies signatures; opening it is safer than replacing the bundle here.
    await open(update.appPath ?? update.ref);
    await showToast({ title: `Opened ${update.name}`, message: "Use its Check for Updates… menu item" });
    return false;
  }
  const toast = await showToast({ style: Toast.Style.Animated, title: `Updating ${update.name}…` });
  try {
    if (update.source === "brew") await brewDo("upgrade", update.ref, Boolean(update.cask));
    else await masUpgrade(update.ref);
    toast.style = Toast.Style.Success;
    toast.title = `${update.name} updated to ${update.available}`;
    return true;
  } catch (error) {
    toast.style = Toast.Style.Failure;
    toast.title = `${update.name} did not update`;
    toast.message = (error as Error).message.split("\n").slice(-3).join(" ");
    return false;
  }
}

function Updates() {
  const { data, isLoading, revalidate } = usePromise(scanUpdates, [], {
    onError: (error) => void showFailureToast(error, { title: "Update check failed" }),
  });
  const updates = data?.updates ?? [];
  const managed = updates.filter((u) => u.source !== "sparkle");

  const installAll = async () => {
    for (const u of managed) await install(u);
    revalidate();
  };

  return (
    <List
      isLoading={isLoading}
      searchBarPlaceholder={isLoading ? "Checking Homebrew, App Store and update feeds…" : "Filter updates"}
    >
      {!isLoading && updates.length === 0 && (
        <List.EmptyView icon={Icon.CheckCircle} title="Everything is up to date" />
      )}
      {(["brew", "mas", "sparkle"] as UpdateSource[]).map((source) => (
        <List.Section key={source} title={SOURCE[source].title}>
          {updates
            .filter((u) => u.source === source)
            .map((u) => (
              <List.Item
                key={u.key}
                icon={u.appPath ? { fileIcon: u.appPath } : Icon.Box}
                title={u.name}
                subtitle={`${u.installed} → ${u.available}`}
                accessories={[
                  { tag: { value: u.cask === false ? "formula" : SOURCE[source].title, color: SOURCE[source].color } },
                ]}
                actions={
                  <ActionPanel>
                    <Action
                      title={source === "sparkle" ? "Open App to Update" : "Update"}
                      icon={Icon.Download}
                      onAction={async () => {
                        if (await install(u)) revalidate();
                      }}
                    />
                    {managed.length > 1 && (
                      <Action
                        title={`Update All ${managed.length} Managed`}
                        icon={Icon.Download}
                        shortcut={{ modifiers: ["cmd", "shift"], key: "u" }}
                        onAction={installAll}
                      />
                    )}
                    {u.releaseNotesUrl && /^https?:\/\//.test(u.releaseNotesUrl) && (
                      <Action.OpenInBrowser title="Release Notes" url={u.releaseNotesUrl} />
                    )}
                    {u.downloadUrl && /^https:\/\//.test(u.downloadUrl) && (
                      <Action.OpenInBrowser title="Download Update" url={u.downloadUrl} />
                    )}
                    <Action
                      title="Check Again"
                      icon={Icon.ArrowClockwise}
                      shortcut={Keyboard.Shortcut.Common.Refresh}
                      onAction={revalidate}
                    />
                  </ActionPanel>
                }
              />
            ))}
        </List.Section>
      ))}
      {(data?.problems.length ?? 0) > 0 && (
        <List.Section title="Not Checked">
          {data?.problems.map((p) => (
            <List.Item key={p} icon={{ source: Icon.Warning, tintColor: Color.Orange }} title={p} />
          ))}
        </List.Section>
      )}
    </List>
  );
}

export default function AppUpdates() {
  return (
    <FeatureGate features={["appUpdates"]}>
      <Updates />
    </FeatureGate>
  );
}
