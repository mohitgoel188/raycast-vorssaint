import { Action, ActionPanel, Color, Form, Icon, Keyboard, List, useNavigation } from "@raycast/api";
import { createDeeplink, showFailureToast, usePromise } from "@raycast/utils";

import { catalog, enableShortcut, fire, setFeatureInstalled } from "../lib/actions";
import { linkUrl } from "../lib/links";
import { GROUP_ORDER, type Group } from "../lib/presentation";
import { COMMAND_BAR_FEATURE, linksUsable, resolveActions, type ResolvedAction } from "../lib/resolve";
import { formatShortcut } from "../lib/shortcut";
import { installedVersion, isRunning, openVorssaint, readPrefs, vorssaintDeclaresScheme } from "../lib/system";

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
  /** The installed Vorssaint registers vorssaint:// links. */
  scheme: boolean;
  /** Links are usable: scheme registered and Command Bar installed. */
  links: boolean;
}

async function load(): Promise<State> {
  const [prefs, running, version, scheme] = await Promise.all([
    readPrefs(),
    isRunning(),
    installedVersion(),
    vorssaintDeclaresScheme(),
  ]);
  const links = linksUsable(catalog, prefs, scheme);
  return { actions: resolveActions(catalog, prefs, links), running, version, scheme, links };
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
  const { running, version, scheme, links } = props.state;
  const stale = version !== null && version !== catalog.appVersion;
  // With links, a stopped Vorssaint is launched by the link itself.
  const showStopped = !running && !links;
  const offerCommandBar = scheme && !links;
  if (!showStopped && !stale && !offerCommandBar) return null;
  return (
    <List.Section title="Status">
      {showStopped && (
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
      {offerCommandBar && (
        <List.Item
          icon={{ source: Icon.Link, tintColor: Color.Blue }}
          title="Install the Command Bar to run actions by link"
          subtitle="No shortcuts needed; its window and shortcut can stay off"
          actions={
            <ActionPanel>
              <Action
                title="Install Command Bar in Vorssaint"
                icon={Icon.PlusCircle}
                onAction={async () => {
                  if (await setFeatureInstalled(COMMAND_BAR_FEATURE, true)) props.onChange();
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

function accessoriesFor(action: ResolvedAction): List.Item.Accessory[] {
  if (action.status !== "ready") {
    return [
      {
        tag: { value: action.status === "shortcutOff" ? "shortcut off" : "unassigned", color: Color.SecondaryText },
        tooltip: action.offSwitches.join(", ") || "No key combination set in Vorssaint",
      },
    ];
  }
  if (action.transport === "link") {
    return [
      ...(action.shortcut ? [{ text: formatShortcut(action.shortcut) }] : []),
      { tag: { value: "link", color: Color.Blue }, tooltip: `vorssaint://run/${action.linkId}` },
    ];
  }
  return [{ tag: action.shortcut ? formatShortcut(action.shortcut) : "no shortcut" }];
}

function ValueForm(props: { action: ResolvedAction }) {
  const { pop } = useNavigation();
  const [lo, hi] = props.action.numericRange ?? [0, 100];
  return (
    <Form
      navigationTitle={props.action.title}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Run"
            onSubmit={async (values: { value: string }) => {
              const n = Number(values.value);
              if (!Number.isInteger(n) || n < lo || n > hi) {
                await showFailureToast(new Error(`Enter a whole number from ${lo} to ${hi}`));
                return;
              }
              pop();
              await fire(props.action, n).catch((e) => showFailureToast(e));
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextField id="value" title={`Value (${lo}–${hi})`} placeholder={`${Math.round((lo + hi) / 2)}`} />
    </Form>
  );
}

function ActionItem(props: { action: ResolvedAction; onChange: () => void }) {
  const { action } = props;
  const takesValue = action.status === "ready" && action.transport === "link" && action.numericRange !== null;

  return (
    <List.Item
      icon={GROUP_ICON[action.group]}
      title={action.title}
      keywords={[action.id, action.group, ...(action.linkId ? [action.linkId] : [])]}
      accessories={accessoriesFor(action)}
      actions={
        <ActionPanel>
          {takesValue && <Action.Push title="Set Value…" icon={Icon.Gauge} target={<ValueForm action={action} />} />}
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
          {action.linkId && (
            <Action.CopyToClipboard
              title="Copy Vorssaint Link"
              content={linkUrl(action.linkId)}
              shortcut={Keyboard.Shortcut.Common.Copy}
            />
          )}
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
