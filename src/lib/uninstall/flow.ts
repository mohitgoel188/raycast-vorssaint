/**
 * The uninstall steps that talk to the person: quit (or force quit) the
 * app, confirm, move to the Trash. Shared by the one-keystroke Uninstall
 * and the Review Leftovers screen so both behave the same.
 */
import { Alert, confirmAlert, showHUD, showToast, Toast } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";

import { moveToTrash } from "../trash";
import { forceQuitApp, isAppRunning, quitApp } from "./scan";

export interface AppRef {
  name: string;
  path: string;
  bundleId: string | null;
}

/** Asks the app to quit, as ⌘Q would. Returns whether nothing from its bundle is left running. */
export async function quitWithToast(app: AppRef): Promise<boolean> {
  const toast = await showToast({ style: Toast.Style.Animated, title: `Quitting ${app.name}…` });
  const gone = await quitApp(app.path, app.bundleId);
  toast.style = gone ? Toast.Style.Success : Toast.Style.Failure;
  toast.title = gone ? `${app.name} quit` : `${app.name} is still running`;
  toast.message = gone ? undefined : "It may be showing a dialog. Use Force Quit (⌃⌥⌘Q) if it is stuck.";
  return gone;
}

/** Kills every process from the bundle, after asking. Returns whether it is gone. */
export async function confirmForceQuit(app: AppRef, reason?: string): Promise<boolean> {
  const ok = await confirmAlert({
    title: `Force quit ${app.name}?`,
    message: `${reason ? reason + " " : ""}Every process from its bundle is killed, helpers included. Unsaved work in it is lost.`,
    primaryAction: { title: "Force Quit", style: Alert.ActionStyle.Destructive },
  });
  if (!ok) return false;
  const gone = await forceQuitApp(app.path);
  if (gone) await showToast({ style: Toast.Style.Success, title: `${app.name} force quit` });
  else
    await showFailureToast(new Error("Some of its processes belong to another user or the system"), {
      title: `${app.name} is still running`,
    });
  return gone;
}

/** Quit, falling back to an offered force quit. True when the app is not running. */
async function ensureNotRunning(app: AppRef): Promise<boolean> {
  if (!(await isAppRunning(app.path))) return true;
  if (
    (await quitApp(app.path, app.bundleId)) ||
    (await confirmForceQuit(app, `${app.name} did not quit when asked.`))
  ) {
    return true;
  }
  await showToast({ style: Toast.Style.Failure, title: `${app.name} is still running; nothing was removed` });
  return false;
}

export interface TrashRequest {
  app: AppRef;
  paths: string[];
  /** The bundle itself is among `paths`, so the app must not be running. */
  removingApp: boolean;
  /** One-line summary for the dialog, from uninstallSummary. */
  summary: string;
  /** Extra line under the summary, e.g. a pointer to Review Leftovers. */
  hint?: string;
}

/** Confirms, quits the app when its bundle goes, and moves everything to the Trash. True when done. */
export async function confirmAndTrash(req: TrashRequest): Promise<boolean> {
  if (req.paths.length === 0) return false;
  const ok = await confirmAlert({
    title: req.removingApp ? `Uninstall ${req.app.name}?` : `Remove leftovers of ${req.app.name}?`,
    message: [`${req.summary} go to the Trash. Finder's Put Back restores them.`, req.hint]
      .filter(Boolean)
      .join("\n\n"),
    primaryAction: { title: "Move to Trash", style: Alert.ActionStyle.Destructive },
  });
  if (!ok) return false;
  try {
    // Checked now rather than at scan time: the app may have started or quit since.
    if (req.removingApp && !(await ensureNotRunning(req.app))) return false;
    await moveToTrash(req.paths);
    await showHUD(`🗑 ${req.app.name}: ${req.paths.length} item(s) moved to Trash`);
    return true;
  } catch (error) {
    await showFailureToast(error, { title: "Could not move everything to the Trash" });
    return false;
  }
}
