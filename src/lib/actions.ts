/**
 * Running a resolved action from Raycast: hand focus back to the app the
 * person was in, then either open its vorssaint:// link or type the
 * shortcut Vorssaint listens for.
 */
import {
  Alert,
  closeMainWindow,
  confirmAlert,
  getPreferenceValues,
  PopToRootType,
  showHUD,
  showToast,
  Toast,
} from "@raycast/api";
import { runAppleScript } from "@raycast/utils";

import catalogJson from "../generated/catalog.json";
import type { Catalog } from "./catalog-types";
import { featureTitle } from "./presentation";
import { linkUrl, splitActionArgument } from "./links";
import { linksUsable, lookupAction, type Prefs, type ResolvedAction } from "./resolve";
import { keystrokeScript } from "./shortcut";
import {
  isKeepAwakeActive,
  isRunning,
  openLink,
  openVorssaint,
  readPrefs,
  setBoolsAndRelaunch,
  vorssaintDeclaresScheme,
} from "./system";

export const catalog = catalogJson as Catalog;

interface Preferences {
  focusDelayMs?: string;
  confirmRelaunch?: boolean;
}

const KEEP_AWAKE_SETTLE_MS = 400;
/** Time a freshly launched Vorssaint needs before its hotkeys are registered. */
const RELAUNCH_SETTLE_MS = 2000;

function focusDelay(): number {
  const parsed = Number.parseInt(getPreferenceValues<Preferences>().focusDelayMs ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 2000 ? parsed : 150;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Whether links can run right now, for the given preferences. */
export async function linksAvailable(prefs: Prefs): Promise<boolean> {
  return linksUsable(catalog, prefs, await vorssaintDeclaresScheme());
}

/**
 * Fires a ready action. Raycast closes first so a window action reaches the
 * window the person was in. `value` is the `v` number for rows that take one.
 */
export async function fire(action: ResolvedAction, value?: number): Promise<void> {
  if (action.status !== "ready") throw new Error(`${action.title} is not ready in Vorssaint`);
  if (action.transport === "keys" && !action.shortcut)
    throw new Error(`${action.title} has no live shortcut in Vorssaint`);
  // A link launches Vorssaint if needed and runs the row once it is up (PR #3807); keys need it running.
  if (action.transport === "keys" && !(await isRunning())) {
    await showToast({ style: Toast.Style.Failure, title: "Vorssaint is not running" });
    return;
  }
  await closeMainWindow({ clearRootSearch: true, popToRootType: PopToRootType.Immediate });
  await sleep(focusDelay());
  if (action.transport === "link" && action.linkId) {
    await openLink(linkUrl(action.linkId, value, action.numericRange));
  } else if (action.shortcut) {
    await runAppleScript(keystrokeScript(action.shortcut));
  }
  if (action.id === "keepAwake" || action.id.startsWith("action.keepAwake")) {
    await sleep(KEEP_AWAKE_SETTLE_MS);
    await showHUD((await isKeepAwakeActive()) ? "☕ Keep awake on" : "Keep awake off");
  }
}

/** Turns on the switches that keep an action's shortcut dead, after asking. */
export async function enableShortcut(action: ResolvedAction): Promise<boolean> {
  if (action.offSwitches.length === 0) return true;
  const ok = await confirmRelaunch(
    `Turn on the ${action.title} shortcut?`,
    `Sets ${action.offSwitches.join(", ")} in Vorssaint and restarts it.`,
  );
  if (!ok) return false;
  await runWithToast("Enabling shortcut…", () =>
    setBoolsAndRelaunch(Object.fromEntries(action.offSwitches.map((k) => [k, true]))),
  );
  return true;
}

export async function setFeatureInstalled(featureId: string, installed: boolean): Promise<boolean> {
  const feature = catalog.features.find((f) => f.id === featureId);
  if (!feature) throw new Error(`Unknown Vorssaint feature ${featureId}`);
  const verb = installed ? "Install" : "Uninstall";
  const ok = await confirmRelaunch(`${verb} ${featureTitle(featureId)}?`, "Vorssaint restarts to apply it.");
  if (!ok) return false;
  await runWithToast(`${verb}ing ${featureTitle(featureId)}…`, () =>
    setBoolsAndRelaunch({ [feature.availabilityKey]: installed }),
  );
  return true;
}

async function confirmRelaunch(title: string, message: string): Promise<boolean> {
  if (getPreferenceValues<Preferences>().confirmRelaunch === false) return true;
  return confirmAlert({
    title,
    message: `${message} A running keep-awake session or recording in Vorssaint stops.`,
    primaryAction: { title: "Restart Vorssaint", style: Alert.ActionStyle.Default },
  });
}

async function runWithToast(title: string, work: () => Promise<void>): Promise<void> {
  const toast = await showToast({ style: Toast.Style.Animated, title });
  try {
    await work();
    toast.style = Toast.Style.Success;
    toast.title = "Done — Vorssaint restarted";
  } catch (error) {
    toast.style = Toast.Style.Failure;
    toast.title = "Could not change Vorssaint";
    toast.message = (error as Error).message;
    throw error;
  }
}

/**
 * Entry point for no-view commands and deeplinks: find the action by id and
 * run it. The id may carry a number for rows that take one: "action.volume?v=40".
 */
export async function runActionById(raw: string): Promise<void> {
  const { id, value } = splitActionArgument(raw);
  const prefs = await readPrefs();
  const links = await linksAvailable(prefs);
  const found = lookupAction(catalog, prefs, id, links);
  if (found.kind === "unknown") {
    await showToast({ style: Toast.Style.Failure, title: `Unknown Vorssaint action "${id}"` });
    return;
  }
  if (found.kind === "needsLinks") {
    await showHUD("This action needs a Vorssaint version with vorssaint:// links and the Command Bar installed");
    return;
  }
  if (found.kind === "featureOff") {
    // A no-view command has ended before a toast button could be clicked,
    // so the offer is a blocking alert instead.
    const feature = found.featureIds[0];
    if (feature && (await setFeatureInstalled(feature, true))) {
      await showHUD(`${featureTitle(feature)} installed — run the command again`);
    }
    return;
  }
  const { action } = found;
  if (action.status === "unassigned") {
    await showHUD(`${action.title} has no shortcut — assign one in Vorssaint`);
    await openVorssaint();
    return;
  }
  if (action.status === "shortcutOff") {
    if (!(await enableShortcut(action))) return;
    const after = lookupAction(catalog, await readPrefs(), action.id, links);
    if (after.kind !== "found" || after.action.status !== "ready") {
      await showHUD(`${action.title} is still not ready in Vorssaint`);
      return;
    }
    await sleep(RELAUNCH_SETTLE_MS);
    await fire(after.action, value);
    return;
  }
  await fire(action, value);
}

/** Body of a dedicated no-view command such as "Copy Text from Screen". */
export function quickCommand(id: string): () => Promise<void> {
  return async () => {
    try {
      await runActionById(id);
    } catch (error) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Vorssaint action failed",
        message: (error as Error).message,
      });
    }
  };
}
