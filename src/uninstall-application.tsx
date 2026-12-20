import { homedir } from "node:os";

import {
  Action,
  ActionPanel,
  Alert,
  Color,
  confirmAlert,
  getApplications,
  Icon,
  Keyboard,
  List,
  showHUD,
  useNavigation,
  type Application,
} from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import { useState } from "react";

import { catalog, setFeatureInstalled } from "./lib/actions";
import { isFeatureInstalled } from "./lib/resolve";
import { readPrefs } from "./lib/system";
import { isSystemApp, type LeftoverKind } from "./lib/uninstall/match";
import { bundleIdOf, isAppRunning, quitApp, readIdentity, scanLeftovers, type ScanResult } from "./lib/uninstall/scan";
import { moveToTrash } from "./lib/trash";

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
              <Action.Push
                title="Review Leftovers"
                icon={Icon.MagnifyingGlass}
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

function formatSize(kb: number | null): string {
  if (kb === null) return "?";
  if (kb < 1024) return `${kb} KB`;
  if (kb < 1024 * 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${(kb / 1024 / 1024).toFixed(2)} GB`;
}

function LeftoverReview(props: { candidate: Candidate; onDone: () => void }) {
  const { app, bundleId } = props.candidate;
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

  const trashSelected = async () => {
    if (selected.length === 0) return;
    const totalKB = (data?.scan.leftovers ?? [])
      .filter((l) => selected.includes(l.path))
      .reduce((sum, l) => sum + (l.sizeKB ?? 0), 0);
    const removingApp = selected.includes(app.path);
    const ok = await confirmAlert({
      title: removingApp ? `Uninstall ${app.name}?` : `Remove ${selected.length} leftovers of ${app.name}?`,
      message: `${selected.length} item(s), ${formatSize(totalKB)} of leftovers, go to the Trash. Finder's Put Back restores them.`,
      primaryAction: { title: "Move to Trash", style: Alert.ActionStyle.Destructive },
    });
    if (!ok) return;
    try {
      if (data?.running && removingApp && bundleId) await quitApp(bundleId);
      await moveToTrash(selected);
      await showHUD(`🗑 ${app.name}: ${selected.length} item(s) moved to Trash`);
      props.onDone();
      pop();
    } catch (error) {
      await showFailureToast(error, { title: "Could not move everything to the Trash" });
      revalidate();
    }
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
            subtitle="It is quit before its bundle goes to the Trash"
          />
        </List.Section>
      )}
      <List.Section title="Application">{item(app.path, app.name, { fileIcon: app.path }, "")}</List.Section>
      {kinds.map((kind) => (
        <List.Section key={kind} title={KIND_TITLE[kind]}>
          {leftovers
            .filter((l) => l.kind === kind)
            .map((l) => item(l.path, l.path.split("/").pop() ?? l.path, Icon.Document, formatSize(l.sizeKB)))}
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
