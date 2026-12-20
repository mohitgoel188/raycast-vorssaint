import { Action, ActionPanel, Alert, Color, confirmAlert, Icon, Keyboard, List, showToast, Toast } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";

import { FeatureGate } from "./components/feature-gate";
import { catalog } from "./lib/actions";
import { run } from "./lib/exec";
import { parseLsofListen, type ListeningPort } from "./lib/parsers";
import { isFeatureInstalled } from "./lib/resolve";
import { readPrefs } from "./lib/system";

async function load(): Promise<{ ports: ListeningPort[]; canKill: boolean }> {
  const [output, prefs] = await Promise.all([
    // lsof exits 1 when nothing is listening; that is an empty list, not an error.
    run("/usr/sbin/lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-FpcLn"]).catch((e: { code?: number; stdout?: string }) =>
      e.code === 1 ? (e.stdout ?? "") : Promise.reject(e),
    ),
    readPrefs(),
  ]);
  return { ports: parseLsofListen(output), canKill: isFeatureInstalled(catalog, prefs, "killProcess") };
}

async function stop(port: ListeningPort, force: boolean, onDone: () => void) {
  const ok = await confirmAlert({
    title: `${force ? "Force quit" : "Stop"} ${port.command} (PID ${port.pid})?`,
    message: `It is listening on port ${port.port}.${force ? " Unsaved work in it is lost." : ""}`,
    primaryAction: { title: force ? "Force Quit" : "Stop", style: Alert.ActionStyle.Destructive },
  });
  if (!ok) return;
  try {
    process.kill(port.pid, force ? "SIGKILL" : "SIGTERM");
    await showToast({ style: Toast.Style.Success, title: `Sent ${force ? "SIGKILL" : "SIGTERM"} to ${port.command}` });
    setTimeout(onDone, 500);
  } catch (error) {
    await showFailureToast(error, { title: `Could not stop ${port.command}` });
  }
}

function Ports() {
  const { data, isLoading, revalidate } = usePromise(load, [], {
    onError: (error) => void showFailureToast(error, { title: "Could not list ports" }),
  });
  return (
    <List isLoading={isLoading} searchBarPlaceholder="Filter by port, process or user">
      <List.EmptyView icon={Icon.Plug} title="Nothing of yours is listening on a TCP port" />
      {(data?.ports ?? []).map((p) => (
        <List.Item
          key={`${p.pid}:${p.port}`}
          icon={{ source: Icon.Plug, tintColor: Color.Blue }}
          title={`:${p.port}`}
          subtitle={p.command}
          keywords={[String(p.port), p.command, String(p.pid), p.user]}
          accessories={[{ text: p.address }, { tag: `PID ${p.pid}` }]}
          actions={
            <ActionPanel>
              {data?.canKill && (
                <>
                  <Action title="Stop Process" icon={Icon.Stop} onAction={() => stop(p, false, revalidate)} />
                  <Action
                    title="Force Quit Process"
                    icon={Icon.XMarkCircle}
                    style={Action.Style.Destructive}
                    shortcut={Keyboard.Shortcut.Common.Remove}
                    onAction={() => stop(p, true, revalidate)}
                  />
                </>
              )}
              <Action.OpenInBrowser title="Open in Browser" url={`http://localhost:${p.port}`} />
              <Action.CopyToClipboard title="Copy Port" content={String(p.port)} />
              <Action.CopyToClipboard title="Copy PID" content={String(p.pid)} />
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

export default function PortManager() {
  return (
    <FeatureGate features={["portManager"]}>
      <Ports />
    </FeatureGate>
  );
}
