import { Action, ActionPanel, Alert, confirmAlert, Icon, Keyboard, List, showHUD } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";

import { FeatureGate } from "./components/feature-gate";
import type { RunningApp } from "./lib/parsers";
import { canQuit, listRunningApps, quitApp, quitApps } from "./lib/running-apps";

async function quitMany(apps: RunningApp[], label: string, onDone: () => void) {
  const targets = apps.filter(canQuit);
  if (targets.length === 0) return;
  const ok = await confirmAlert({
    title: `${label}?`,
    message: targets.map((a) => a.name).join(", "),
    primaryAction: { title: label, style: Alert.ActionStyle.Destructive },
  });
  if (!ok) return;
  const failed = await quitApps(targets);
  await showHUD(failed.length ? `Some apps did not quit: ${failed.join(", ")}` : `Quit ${targets.length} app(s)`);
  onDone();
}

function Apps() {
  const { data, isLoading, revalidate } = usePromise(listRunningApps, [], {
    onError: (error) => void showFailureToast(error, { title: "Could not list running apps" }),
  });
  const apps = data ?? [];
  // Raycast is in front while this list is open; "the front app" is the one behind it.
  const others = apps.filter((a) => !a.frontmost);

  const bulk = (
    <>
      <Action
        title="Quit All Apps"
        icon={Icon.XMarkTopRightSquare}
        style={Action.Style.Destructive}
        shortcut={{ modifiers: ["cmd", "shift"], key: "q" }}
        onAction={() => quitMany(apps, "Quit All Apps", revalidate)}
      />
      <Action
        title="Quit All Except This One"
        icon={Icon.XMarkCircleHalfDash}
        shortcut={{ modifiers: ["cmd", "opt"], key: "q" }}
        onAction={() => quitMany(others, "Quit Other Apps", revalidate)}
      />
    </>
  );

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Filter running apps">
      {apps.map((app) => (
        <List.Item
          key={`${app.bundleId}-${app.name}`}
          icon={app.path ? { fileIcon: app.path } : Icon.AppWindow}
          title={app.name}
          subtitle={canQuit(app) ? undefined : "kept running"}
          actions={
            <ActionPanel>
              {canQuit(app) && app.bundleId && (
                <Action
                  title={`Quit ${app.name}`}
                  icon={Icon.XMarkCircle}
                  onAction={async () => {
                    try {
                      await quitApp(app.bundleId as string);
                      await showHUD(`Quit ${app.name}`);
                      revalidate();
                    } catch (error) {
                      await showFailureToast(error, { title: `${app.name} did not quit` });
                    }
                  }}
                />
              )}
              {canQuit(app) && (
                <Action
                  title={`Quit All Except ${app.name}`}
                  icon={Icon.XMarkCircleHalfDash}
                  onAction={() =>
                    quitMany(
                      apps.filter((a) => a !== app),
                      `Quit All Except ${app.name}`,
                      revalidate,
                    )
                  }
                />
              )}
              {bulk}
              <Action
                title="Refresh"
                icon={Icon.ArrowClockwise}
                shortcut={Keyboard.Shortcut.Common.Refresh}
                onAction={revalidate}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

export default function QuitApps() {
  return (
    <FeatureGate features={["quitApps"]}>
      <Apps />
    </FeatureGate>
  );
}
