import { Action, ActionPanel, Alert, closeMainWindow, Color, confirmAlert, Icon, List, showHUD } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";

import { FeatureGate } from "./components/feature-gate";
import { catalog } from "./lib/actions";
import { isFeatureInstalled } from "./lib/resolve";
import { readPrefs } from "./lib/system";
import { TOGGLES, type ToggleDef, type ToggleId } from "./lib/toggles";

const ICON: Record<ToggleId, Icon> = {
  darkMode: Icon.Moon,
  hiddenFiles: Icon.EyeDisabled,
  desktopIcons: Icon.Desktop,
  micMute: Icon.MicrophoneDisabled,
  emptyTrash: Icon.Trash,
  ejectDisks: Icon.Eject,
  lockScreen: Icon.Lock,
  displayOff: Icon.Monitor,
  screenSaver: Icon.Image,
};

/** Toggles whose effect only makes sense once Raycast's window is gone. */
const CLOSES_WINDOW = new Set<ToggleId>(["lockScreen", "displayOff", "screenSaver"]);

async function load(): Promise<{ def: ToggleDef; on: boolean | null }[]> {
  const prefs = await readPrefs();
  const visible = TOGGLES.filter((t) => isFeatureInstalled(catalog, prefs, t.feature));
  return Promise.all(visible.map(async (def) => ({ def, on: def.read ? await def.read().catch(() => null) : null })));
}

async function runToggle(def: ToggleDef, onDone: () => void) {
  if (def.confirm) {
    const ok = await confirmAlert({
      title: `${def.title}?`,
      message: def.confirm,
      primaryAction: { title: def.title, style: Alert.ActionStyle.Destructive },
    });
    if (!ok) return;
  }
  try {
    if (CLOSES_WINDOW.has(def.id)) await closeMainWindow();
    await showHUD(await def.apply());
    onDone();
  } catch (error) {
    await showFailureToast(error, { title: `${def.title} failed` });
  }
}

function Toggles() {
  const { data, isLoading, revalidate } = usePromise(load, [], {
    onError: (error) => void showFailureToast(error, { title: "Could not read toggle states" }),
  });
  return (
    <List isLoading={isLoading} searchBarPlaceholder="Search toggles">
      {(data ?? []).map(({ def, on }) => (
        <List.Item
          key={def.id}
          icon={ICON[def.id]}
          title={def.title}
          accessories={
            on === null ? [] : [{ tag: { value: on ? "On" : "Off", color: on ? Color.Green : Color.SecondaryText } }]
          }
          actions={
            <ActionPanel>
              <Action
                title={def.read ? "Toggle" : "Run"}
                icon={ICON[def.id]}
                onAction={() => runToggle(def, revalidate)}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

export default function QuickToggles() {
  return (
    <FeatureGate features={["quickToggles"]}>
      <Toggles />
    </FeatureGate>
  );
}
