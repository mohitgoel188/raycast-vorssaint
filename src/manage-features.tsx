import { Action, ActionPanel, Color, Icon, List } from "@raycast/api";
import { showFailureToast, usePromise } from "@raycast/utils";

import { catalog, setFeatureInstalled } from "./lib/actions";
import { featureTitle } from "./lib/presentation";
import { isFeatureInstalled } from "./lib/resolve";
import { readPrefs } from "./lib/system";

export default function ManageFeatures() {
  const {
    data: prefs,
    isLoading,
    revalidate,
  } = usePromise(readPrefs, [], {
    onError: (error) => void showFailureToast(error, { title: "Could not read Vorssaint" }),
  });
  const features = catalog.features
    .map((f) => ({
      ...f,
      title: featureTitle(f.id),
      installed: prefs ? isFeatureInstalled(catalog, prefs, f.id) : false,
    }))
    .sort((a, b) => a.title.localeCompare(b.title));

  const section = (installed: boolean) => (
    <List.Section title={installed ? "Installed" : "Not Installed"}>
      {features
        .filter((f) => f.installed === installed)
        .map((f) => (
          <List.Item
            key={f.id}
            title={f.title}
            keywords={[f.id]}
            icon={
              installed
                ? { source: Icon.CheckCircle, tintColor: Color.Green }
                : { source: Icon.Circle, tintColor: Color.SecondaryText }
            }
            actions={
              <ActionPanel>
                <Action
                  title={installed ? "Uninstall Feature" : "Install Feature"}
                  icon={installed ? Icon.MinusCircle : Icon.PlusCircle}
                  onAction={async () => {
                    try {
                      if (await setFeatureInstalled(f.id, !installed)) revalidate();
                    } catch (error) {
                      await showFailureToast(error, { title: "Could not change Vorssaint" });
                    }
                  }}
                />
                <Action.CopyToClipboard title="Copy Feature ID" content={f.id} />
              </ActionPanel>
            }
          />
        ))}
    </List.Section>
  );

  return (
    <List isLoading={isLoading} searchBarPlaceholder="Search Vorssaint features">
      {section(true)}
      {section(false)}
    </List>
  );
}
