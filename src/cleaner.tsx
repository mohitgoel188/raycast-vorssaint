import { homedir } from "node:os";

import { Action, ActionPanel, Alert, Color, confirmAlert, Icon, Keyboard, List, showHUD } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import { useState } from "react";

import { FeatureGate } from "./components/feature-gate";
import { scanCleaner, type CleanerCategory, type CleanerItem } from "./lib/cleaner-scan";
import { formatKB } from "./lib/format";
import { moveToTrash } from "./lib/trash";

const CATEGORY: Record<CleanerCategory, { title: string; icon: Icon }> = {
  caches: { title: "App Caches", icon: Icon.HardDrive },
  logs: { title: "Logs", icon: Icon.Document },
  developer: { title: "Developer Junk", icon: Icon.Hammer },
  screenshots: { title: "Forgotten Screenshots (30+ days)", icon: Icon.Image },
};
const ORDER: CleanerCategory[] = ["caches", "logs", "developer", "screenshots"];

function Cleaner() {
  const { data, isLoading, revalidate } = usePromise(() => scanCleaner(), [], {
    onError: (error) => void showFailureToast(error, { title: "Scan failed" }),
  });
  // Overrides of each item's pre-checked default, keyed by path.
  const [overrides, setOverrides] = useState<Map<string, boolean>>(new Map());
  const items = data ?? [];
  const isChecked = (i: CleanerItem) => overrides.get(i.path) ?? i.prechecked;
  const checked = items.filter(isChecked);
  const checkedKB = checked.reduce((sum, i) => sum + i.sizeKB, 0);

  const setMany = (targets: CleanerItem[], value: boolean) =>
    setOverrides((prev) => {
      const next = new Map(prev);
      for (const t of targets) next.set(t.path, value);
      return next;
    });

  const clean = async () => {
    if (checked.length === 0) return;
    const ok = await confirmAlert({
      title: `Move ${checked.length} item(s), ${formatKB(checkedKB)}, to the Trash?`,
      message: "Apps rebuild caches and logs as needed. Finder's Put Back restores anything until you empty the Trash.",
      primaryAction: { title: "Move to Trash", style: Alert.ActionStyle.Destructive },
    });
    if (!ok) return;
    try {
      await moveToTrash(checked.map((i) => i.path));
      await showHUD(`🧹 ${formatKB(checkedKB)} moved to the Trash`);
      setOverrides(new Map());
      revalidate();
    } catch (error) {
      await showFailureToast(error, { title: "Some items could not be moved" });
      revalidate();
    }
  };

  return (
    <List
      isLoading={isLoading}
      navigationTitle={`Cleaner — ${formatKB(checkedKB)} selected`}
      searchBarPlaceholder={isLoading ? "Measuring caches, logs and developer junk…" : "Filter items"}
    >
      {ORDER.map((category) => {
        const group = items.filter((i) => i.category === category);
        if (group.length === 0) return null;
        const groupKB = group.reduce((s, i) => s + i.sizeKB, 0);
        return (
          <List.Section key={category} title={CATEGORY[category].title} subtitle={formatKB(groupKB)}>
            {group.map((item) => {
              const on = isChecked(item);
              return (
                <List.Item
                  key={item.path}
                  icon={CATEGORY[category].icon}
                  title={item.path.split("/").pop() ?? item.path}
                  subtitle={item.path.replace(homedir(), "~")}
                  accessories={[
                    { text: formatKB(item.sizeKB) },
                    {
                      icon: on
                        ? { source: Icon.CheckCircle, tintColor: Color.Red }
                        : { source: Icon.Circle, tintColor: Color.SecondaryText },
                      tooltip: item.prechecked ? "Safe to rebuild" : "Review first",
                    },
                  ]}
                  actions={
                    <ActionPanel>
                      <Action
                        title={on ? "Keep This Item" : "Clean This Item"}
                        icon={Icon.Checkmark}
                        onAction={() => setMany([item], !on)}
                      />
                      <Action
                        title={`Move ${checked.length} Selected to Trash`}
                        icon={Icon.Trash}
                        style={Action.Style.Destructive}
                        shortcut={Keyboard.Shortcut.Common.Remove}
                        onAction={clean}
                      />
                      <Action
                        title="Select All in Section"
                        icon={Icon.CheckCircle}
                        shortcut={{ modifiers: ["cmd", "opt"], key: "a" }}
                        onAction={() => setMany(group, true)}
                      />
                      <Action
                        title="Deselect All in Section"
                        icon={Icon.Circle}
                        shortcut={{ modifiers: ["cmd", "opt", "shift"], key: "a" }}
                        onAction={() => setMany(group, false)}
                      />
                      <Action.ShowInFinder path={item.path} />
                      <Action
                        title="Rescan"
                        icon={Icon.ArrowClockwise}
                        shortcut={Keyboard.Shortcut.Common.Refresh}
                        onAction={revalidate}
                      />
                    </ActionPanel>
                  }
                />
              );
            })}
          </List.Section>
        );
      })}
    </List>
  );
}

export default function CleanerCommand() {
  return (
    <FeatureGate features={["cleaner"]}>
      <Cleaner />
    </FeatureGate>
  );
}
