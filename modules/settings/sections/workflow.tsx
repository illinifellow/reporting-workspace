/**
 * Workflow: pin the active case, open the next case automatically after signing (Auto Next,
 * on by default), fix look-alike letters, and how saving works.
 */
import { SettingRow } from "@/components/settingRow";
import { useStrings } from "@/modules/i18n";
import { ToggleRow } from "@/modules/settings/sections/toggleRow";
import { resolveSettingsStrings } from "@/modules/settings/strings";

/** @returns The Workflow section. */
export const WorkflowSection = () => {
  const strings = useStrings(resolveSettingsStrings).workflow;
  return (
    <>
      <ToggleRow
        section={"workflow"}
        field={"pinActiveCase"}
        label={strings.pinActiveCase}
        description={strings.pinActiveCaseDescription}
      />
      <ToggleRow
        section={"workflow"}
        field={"autoNext"}
        label={strings.autoNext}
        description={strings.autoNextDescription}
      />
      <ToggleRow
        section={"workflow"}
        field={"fixLookalikeLetters"}
        label={strings.fixLookalike}
        description={strings.fixLookalikeDescription}
      />
      <SettingRow
        label={strings.autosave}
        description={strings.autosaveDescription}
      >
        {() => null}
      </SettingRow>
    </>
  );
};

export default WorkflowSection;
