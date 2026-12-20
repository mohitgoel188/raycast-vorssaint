import type { LaunchProps } from "@raycast/api";
import { showFailureToast } from "@raycast/utils";

import { runActionById } from "./lib/actions";

/** Runs any Vorssaint action by id. Quicklinks made from the action list point here. */
export default async function RunAction(props: LaunchProps<{ arguments: Arguments.RunAction }>) {
  try {
    await runActionById(props.arguments.action);
  } catch (error) {
    await showFailureToast(error, { title: "Vorssaint action failed" });
  }
}
