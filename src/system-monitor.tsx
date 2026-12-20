import { Action, ActionPanel, Color, Icon, List } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import { useEffect } from "react";

import { FeatureGate } from "./components/feature-gate";
import { catalog } from "./lib/actions";
import { formatBytes, formatKB, percent } from "./lib/format";
import { takeSnapshot } from "./lib/monitor";
import { isFeatureInstalled } from "./lib/resolve";
import { readPrefs } from "./lib/system";

const REFRESH_MS = 2000;
const MONITOR_FEATURES = ["monitorCPU", "monitorMemory", "monitorDisk", "monitorPower", "monitorGPU", "monitorNetwork"];

function level(fraction: number): Color {
  if (fraction >= 0.9) return Color.Red;
  if (fraction >= 0.7) return Color.Orange;
  return Color.Green;
}

async function load() {
  const [prefs, snap] = await Promise.all([readPrefs(), takeSnapshot()]);
  const on = (f: string) => isFeatureInstalled(catalog, prefs, f);
  return {
    snap,
    show: { cpu: on("monitorCPU"), memory: on("monitorMemory"), disk: on("monitorDisk"), power: on("monitorPower") },
  };
}

function Monitor() {
  const { data, isLoading, revalidate } = usePromise(load, [], {
    onError: (error) => void showFailureToast(error, { title: "Could not sample the system" }),
  });
  useEffect(() => {
    const id = setInterval(revalidate, REFRESH_MS);
    return () => clearInterval(id);
  }, [revalidate]);

  const s = data?.snap;
  const show = data?.show;
  const busy = s?.cpu ? (s.cpu.user + s.cpu.sys) / 100 : 0;
  const memFraction = s?.memory ? s.memory.usedBytes / s.memory.totalBytes : 0;
  const diskFraction = s?.disk ? s.disk.usedKB / (s.disk.usedKB + s.disk.availableKB) : 0;
  const actions = (
    <ActionPanel>
      <Action.Open title="Open Activity Monitor" target="/System/Applications/Utilities/Activity Monitor.app" />
    </ActionPanel>
  );

  return (
    <List isLoading={isLoading && !data} navigationTitle="System Monitor (live)">
      <List.Section title="Overview">
        {show?.cpu && s?.cpu && (
          <List.Item
            icon={{ source: Icon.Gauge, tintColor: level(busy) }}
            title="CPU"
            subtitle={`${s.cpu.user.toFixed(0)}% user · ${s.cpu.sys.toFixed(0)}% system`}
            accessories={[{ tag: { value: `${Math.round(busy * 100)}%`, color: level(busy) } }]}
            actions={actions}
          />
        )}
        {show?.memory && s?.memory && (
          <List.Item
            icon={{ source: Icon.MemoryChip, tintColor: level(memFraction) }}
            title="Memory"
            subtitle={`${formatBytes(s.memory.usedBytes)} of ${formatBytes(s.memory.totalBytes)} · ${formatBytes(s.memory.compressedBytes)} compressed`}
            accessories={[
              { tag: { value: percent(s.memory.usedBytes, s.memory.totalBytes), color: level(memFraction) } },
            ]}
            actions={actions}
          />
        )}
        {show?.disk && s?.disk && (
          <List.Item
            icon={{ source: Icon.HardDrive, tintColor: level(diskFraction) }}
            title="Disk"
            subtitle={`${formatKB(s.disk.availableKB)} free of ${formatKB(s.disk.totalKB)}`}
            accessories={[{ tag: { value: `${Math.round(diskFraction * 100)}% used`, color: level(diskFraction) } }]}
            actions={actions}
          />
        )}
        {show?.power && s?.battery && (
          <List.Item
            icon={{ source: Icon.Battery, tintColor: level(1 - s.battery.percent / 100) }}
            title="Battery"
            subtitle={[s.battery.state, s.battery.remaining && `${s.battery.remaining} left`, s.battery.source]
              .filter(Boolean)
              .join(" · ")}
            accessories={[{ tag: `${s.battery.percent}%` }]}
            actions={actions}
          />
        )}
      </List.Section>
      {show?.cpu && (
        <List.Section title="Top Processes by CPU">
          {(s?.topProcesses ?? []).map((p) => (
            <List.Item
              key={p.pid}
              icon={Icon.Terminal}
              title={p.command}
              subtitle={`PID ${p.pid}`}
              accessories={[{ text: formatKB(p.rssKB) }, { tag: `${p.cpu.toFixed(1)}%` }]}
              actions={actions}
            />
          ))}
        </List.Section>
      )}
    </List>
  );
}

export default function SystemMonitor() {
  return (
    <FeatureGate features={MONITOR_FEATURES}>
      <Monitor />
    </FeatureGate>
  );
}
