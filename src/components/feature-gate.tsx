import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";
import type { ReactNode } from "react";

import { catalog, setFeatureInstalled } from "../lib/actions";
import { featureTitle } from "../lib/presentation";
import { isFeatureInstalled } from "../lib/resolve";
import { readPrefs } from "../lib/system";

/**
 * Renders `children` only while one of `features` is installed in Vorssaint;
 * otherwise an empty view offering to install the first one. Every native
 * command follows Vorssaint's Features hub this way.
 */
export function FeatureGate(props: { features: string[]; children: ReactNode }) {
  const {
    data: installed,
    isLoading,
    revalidate,
  } = usePromise(
    async (ids: string[]) => {
      const prefs = await readPrefs();
      return ids.some((id) => isFeatureInstalled(catalog, prefs, id));
    },
    [props.features],
    { onError: (error) => void showFailureToast(error, { title: "Could not read Vorssaint" }) },
  );

  if (installed) return <>{props.children}</>;
  const first = props.features[0];
  return (
    <List isLoading={isLoading}>
      {installed === false && (
        <List.EmptyView
          icon={Icon.PlusCircle}
          title={`${featureTitle(first)} is not installed in Vorssaint`}
          description="This command follows Vorssaint's Features hub. Press ↵ to install it."
          actions={
            <ActionPanel>
              <Action
                title={`Install ${featureTitle(first)} in Vorssaint`}
                icon={Icon.PlusCircle}
                onAction={async () => {
                  if (await setFeatureInstalled(first, true)) revalidate();
                }}
              />
            </ActionPanel>
          }
        />
      )}
    </List>
  );
}
