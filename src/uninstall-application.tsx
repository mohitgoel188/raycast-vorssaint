import { homedir } from "node:os";

import {
  Action,
  ActionPanel,
  Color,
  getApplications,
  Icon,
  Keyboard,
  List,
  showToast,
  Toast,
  useNavigation,
  type Application,
} from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import { useState } from "react";

import { catalog, setFeatureInstalled } from "./lib/actions";
import { isFeatureInstalled } from "./lib/resolve";
import { readPrefs } from "./lib/system";
import { isSystemApp, type LeftoverKind } from "./lib/uninstall/match";
import { confirmAndTrash, confirmForceQuit, quitWithToast, type AppRef } from "./lib/uninstall/flow";
import { bundleIdOf, isAppRunning, readIdentity, scanLeftovers, type ScanResult } from "./lib/uninstall/scan";
import { uninstallSummary } from "./lib/uninstall/summary";
import { formatKB } from "./lib/format";

const FEATURE = "uninstaller";
const APP_ROOTS = ["/Applications/", `${homedir()}/Applications/`];

const KIND_TITLE: Record<LeftoverKind, string> = {
  support: "Application Support",
  caches: "Caches",
  preferences: "Preferences",
  logs: "Logs",
  state: "Saved State",
  containers: "Containers",
  other: "Helpers & Plug-ins",
};

interface Candidate {
  app: Application;
  bundleId: string | null;
}

const appRef = (c: Candidate): AppRef => ({ name: c.app.name, path: c.app.path, bundleId: c.bundleId });

const REVIEW_HINT = "To keep some of these files, cancel and use Review Leftovers (⌘↵).";

/** ↵ on an app: find everything, one confirmation, gone. Like dropping an app on AppCleaner. */
async function quickUninstall(c: Candidate, onDone: () => void): Promise<void> {
  const toast = await showToast({ style: Toast.Style.Animated, title: `Finding ${c.app.name}'s leftovers…` });
  let scan: ScanResult;
  try {
    scan = await scanLeftovers(await readIdentity(c.app.path, c.app.name));
  } catch (error) {
    toast.style = Toast.Style.Failure;
    toast.title = `Could not scan ${c.app.name}`;
    toast.message = (error as Error).message;
    return;
  }
  await toast.hide();
  const notSearched = scan.unreadable.length
    ? `${scan.unreadable.length} protected folder(s) were not searched; give Raycast Full Disk Access to include them.`
    : "";
  const done = await confirmAndTrash({
    app: appRef(c),
    paths: [c.app.path, ...scan.leftovers.map((l) => l.path)],
    removingApp: true,
    summary: uninstallSummary({ appName: c.app.name, includesApp: true, leftovers: scan.leftovers }),
    hint: [notSearched, REVIEW_HINT].filter(Boolean).join(" "),
  });
  if (done) onDone();
}

async function loadApps(): Promise<{ installed: boolean; apps: Candidate[] }> {
  const prefs = await readPrefs();
  if (!isFeatureInstalled(catalog, prefs, FEATURE)) return { installed: false, apps: [] };
  const apps = (await getApplications()).filter((a) => APP_ROOTS.some((root) => a.path.startsWith(root)));
  const withIds = await Promise.all(
    apps.map(async (app) => ({ app, bundleId: app.bundleId ?? (await bundleIdOf(app.path)) })),
  );
  return {
    installed: true,
    apps: withIds
      .filter((c) => !isSystemApp(c.app.path, c.bundleId))
      .sort((a, b) => a.app.name.localeCompare(b.app.name)),
  };
}

export default function UninstallApplication() {
  const { data, isLoading, revalidate } = usePromise(loadApps, [], {
    onError: (error) => void showFailureToast(error, { title: "Could not list applications" }),
  });

  if (data && !data.installed) {
    return (
      <List>
        <List.EmptyView
          icon={Icon.Trash}
          title="Uninstaller is not installed in Vorssaint"
          description="This command follows Vorssaint's feature switch. Press ↵ to install it."
          actions={
            <ActionPanel>
              <Action
                title="Install Uninstaller in Vorssaint"
                icon={Icon.PlusCircle}
                onAction={async () => {
                  if (await setFeatureInstalled(FEATURE, true)) revalidate();
                }}
              />
            </ActionPanel>
          }
        />
      </List>
    );
  }

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Choose an app to uninstall">
      {(data?.apps ?? []).map((c) => (
        <List.Item
          key={c.app.path}
          icon={{ fileIcon: c.app.path }}
          title={c.app.name}
          subtitle={c.bundleId ?? undefined}
          accessories={[{ text: c.app.path.startsWith("/Applications/") ? undefined : "~/Applications" }]}
          actions={
            <ActionPanel>
              <Action
                title="Uninstall"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                onAction={() => quickUninstall(c, revalidate)}
              />
              <Action.Push
                title="Review Leftovers…"
                icon={Icon.MagnifyingGlass}
                shortcut={{ modifiers: ["cmd"], key: "return" }}
                target={<LeftoverReview candidate={c} onDone={revalidate} />}
              />
              <Action.ShowInFinder path={c.app.path} />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

interface Review {
  scan: ScanResult;
  running: boolean;
}

function LeftoverReview(props: { candidate: Candidate; onDone: () => void }) {
  const { app } = props.candidate;
  const { pop } = useNavigation();
  const [deselected, setDeselected] = useState<Set<string>>(new Set());
  const { data, isLoading, revalidate } = usePromise(
    async (path: string, name: string): Promise<Review> => {
      const identity = await readIdentity(path, name);
      const [scan, running] = await Promise.all([scanLeftovers(identity), isAppRunning(path)]);
      return { scan, running };
    },
    [app.path, app.name],
    { onError: (error) => void showFailureToast(error, { title: "Could not scan leftovers" }) },
  );

  const all = [app.path, ...(data?.scan.leftovers.map((l) => l.path) ?? [])];
  const selected = all.filter((p) => !deselected.has(p));
  const toggle = (path: string) =>
    setDeselected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const ref = appRef(props.candidate);
  const quit = async () => {
    await quitWithToast(ref);
    revalidate();
  };
  const forceQuit = async () => {
    await confirmForceQuit(ref);
    revalidate();
  };

  const runningActions = (
    <>
      <Action title={`Quit ${app.name}`} icon={Icon.XMarkCircle} onAction={quit} />
      <Action
        title={`Force Quit ${app.name}`}
        icon={Icon.ExclamationMark}
        style={Action.Style.Destructive}
        shortcut={{ modifiers: ["ctrl", "opt", "cmd"], key: "q" }}
        onAction={forceQuit}
      />
    </>
  );

  const trashSelected = async () => {
    const chosen = (data?.scan.leftovers ?? []).filter((l) => selected.includes(l.path));
    const removingApp = selected.includes(app.path);
    const done = await confirmAndTrash({
      app: ref,
      paths: selected,
      removingApp,
      summary: uninstallSummary({ appName: app.name, includesApp: removingApp, leftovers: chosen }),
    });
    if (done) {
      props.onDone();
      pop();
    } else revalidate();
  };

  const item = (path: string, title: string, icon: List.Item.Props["icon"], size: string) => {
    const on = !deselected.has(path);
    return (
      <List.Item
        key={path}
        icon={icon}
        title={title}
        subtitle={path.replace(homedir(), "~")}
        accessories={[
          { text: size },
          {
            icon: on
              ? { source: Icon.CheckCircle, tintColor: Color.Red }
              : { source: Icon.Circle, tintColor: Color.SecondaryText },
          },
        ]}
        actions={
          <ActionPanel>
            <Action
              title={on ? "Keep This Item" : "Remove This Item"}
              icon={Icon.Checkmark}
              onAction={() => toggle(path)}
            />
            <Action
              title={`Move ${selected.length} Selected to Trash`}
              icon={Icon.Trash}
              style={Action.Style.Destructive}
              shortcut={Keyboard.Shortcut.Common.Remove}
              onAction={trashSelected}
            />
            {data?.running && runningActions}
            <Action.ShowInFinder path={path} />
            <Action.CopyToClipboard title="Copy Path" content={path} />
          </ActionPanel>
        }
      />
    );
  };

  const leftovers = data?.scan.leftovers ?? [];
  const kinds = [...new Set(leftovers.map((l) => l.kind))];

  return (
    <List isLoading={isLoading} navigationTitle={`Uninstall ${app.name}`} searchBarPlaceholder="Filter items">
      {data?.running && (
        <List.Section title="Warning">
          <List.Item
            icon={{ source: Icon.Warning, tintColor: Color.Orange }}
            title={`${app.name} is running`}
            subtitle="Quit it here (↵), or it is quit when you move it to the Trash"
            actions={
              <ActionPanel>
                {runningActions}
                <Action
                  title="Check Again"
                  icon={Icon.ArrowClockwise}
                  shortcut={Keyboard.Shortcut.Common.Refresh}
                  onAction={revalidate}
                />
              </ActionPanel>
            }
          />
        </List.Section>
      )}
      <List.Section title="Application">{item(app.path, app.name, { fileIcon: app.path }, "")}</List.Section>
      {kinds.map((kind) => (
        <List.Section key={kind} title={KIND_TITLE[kind]}>
          {leftovers
            .filter((l) => l.kind === kind)
            .map((l) => item(l.path, l.path.split("/").pop() ?? l.path, Icon.Document, formatKB(l.sizeKB)))}
        </List.Section>
      ))}
      {(data?.scan.unreadable.length ?? 0) > 0 && (
        <List.Section title="Not Searched">
          {data?.scan.unreadable.map((dir) => (
            <List.Item
              key={dir}
              icon={{ source: Icon.Lock, tintColor: Color.SecondaryText }}
              title={dir.replace(homedir(), "~")}
              subtitle="Give Raycast Full Disk Access to search here"
            />
          ))}
        </List.Section>
      )}
    </List>
  );
}
