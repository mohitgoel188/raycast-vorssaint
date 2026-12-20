import { Action, ActionPanel, Color, Icon, Keyboard, List } from "@raycast/api";
import { createDeeplink, showFailureToast, usePromise } from "@raycast/utils";

import { catalog, enableShortcut, fire } from "../lib/actions";
import { GROUP_ORDER, type Group } from "../lib/presentation";
import { resolveActions, type ResolvedAction } from "../lib/resolve";
import { formatShortcut } from "../lib/shortcut";
import { installedVersion, isRunning, openVorssaint, readPrefs } from "../lib/system";

const GROUP_ICON: Record<Group, Icon> = {
  Capture: Icon.Camera,
  Windows: Icon.AppWindowGrid2x2,
  "Clipboard & Text": Icon.Clipboard,
  Tools: Icon.Hammer,
  Sound: Icon.SpeakerOn,
  "Energy & Display": Icon.LightBulb,
};

interface State {
  actions: ResolvedAction[];
  running: boolean;
  version: string | null;
}

async function load(): Promise<State> {
  const [prefs, running, version] = await Promise.all([readPrefs(), isRunning(), installedVersion()]);
  return { actions: resolveActions(catalog, prefs), running, version };
}

export function ActionList(props: { groups?: Group[]; navigationTitle?: string }) {
  const { data, isLoading, revalidate } = usePromise(load, [], {
    onError: (error) => void showFailureToast(error, { title: "Could not read Vorssaint" }),
  });
  const actions = (data?.actions ?? []).filter((a) => !props.groups || props.groups.includes(a.group));
  const ready = actions.filter((a) => a.status === "ready");
  const needsSetup = actions.filter((a) => a.status !== "ready");
  const groups = GROUP_ORDER.filter((g) => !props.groups || props.groups.includes(g));

  return (
    <List isLoading={isLoading} navigationTitle={props.navigationTitle} searchBarPlaceholder="Search Vorssaint actions">
      {data && <StatusSection state={data} onChange={revalidate} />}
      {groups.map((group) => (
        <List.Section key={group} title={group}>
          {ready
            .filter((a) => a.group === group)
            .map((a) => (
              <ActionItem key={a.id} action={a} onChange={revalidate} />
            ))}
        </List.Section>
      ))}
      <List.Section title="Needs Setup in Vorssaint" subtitle={`${needsSetup.length}`}>
        {needsSetup.map((a) => (
          <ActionItem key={a.id} action={a} onChange={revalidate} />
        ))}
      </List.Section>
    </List>
  );
}

function StatusSection(props: { state: State; onChange: () => void }) {
  const { running, version } = props.state;
  const stale = version !== null && version !== catalog.appVersion;
  if (running && !stale) return null;
  return (
    <List.Section title="Status">
      {!running && (
        <List.Item
          icon={{ source: Icon.ExclamationMark, tintColor: Color.Red }}
          title="Vorssaint is not running"
          subtitle="Actions need it running"
          actions={
            <ActionPanel>
              <Action
                title="Launch Vorssaint"
                icon={Icon.Play}
                onAction={async () => {
                  await openVorssaint();
                  props.onChange();
                }}
              />
            </ActionPanel>
          }
        />
      )}
      {stale && (
        <List.Item
          icon={{ source: Icon.Warning, tintColor: Color.Orange }}
          title={`Catalog built for Vorssaint ${catalog.appVersion}, installed ${version}`}
          subtitle="Run `npm run catalog` in the extension folder"
        />
      )}
    </List.Section>
  );
}

function ActionItem(props: { action: ResolvedAction; onChange: () => void }) {
  const { action } = props;
  const keys = action.shortcut ? formatShortcut(action.shortcut) : "no shortcut";
  const accessories: List.Item.Accessory[] =
    action.status === "ready"
      ? [{ tag: keys }]
      : [
          {
            tag: {
              value: action.status === "shortcutOff" ? "shortcut off" : "unassigned",
              color: Color.SecondaryText,
            },
            tooltip: action.offSwitches.join(", ") || "No key combination set in Vorssaint",
          },
        ];

  return (
    <List.Item
      icon={GROUP_ICON[action.group]}
      title={action.title}
      keywords={[action.id, action.group]}
      accessories={accessories}
      actions={
        <ActionPanel>
          {action.status === "ready" && (
            <Action title="Run" icon={Icon.Play} onAction={() => fire(action).catch((e) => showFailureToast(e))} />
          )}
          {action.status === "shortcutOff" && (
            <Action
              title="Turn on Shortcut in Vorssaint"
              icon={Icon.Power}
              onAction={async () => {
                if (await enableShortcut(action)) props.onChange();
              }}
            />
          )}
          {action.status === "unassigned" && (
            <Action title="Assign Shortcut in Vorssaint" icon={Icon.Keyboard} onAction={() => openVorssaint()} />
          )}
          <Action.CreateQuicklink
            title="Create Quicklink"
            quicklink={{
              name: `Vorssaint: ${action.title}`,
              link: createDeeplink({ command: "run-action", arguments: { action: action.id } }),
            }}
          />
          <Action.CopyToClipboard title="Copy Action ID" content={action.id} />
          <Action
            title="Refresh"
            icon={Icon.ArrowClockwise}
            shortcut={Keyboard.Shortcut.Common.Refresh}
            onAction={props.onChange}
          />
        </ActionPanel>
      }
    />
  );
}
