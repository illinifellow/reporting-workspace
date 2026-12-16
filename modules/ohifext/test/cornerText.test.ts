/**
 * The viewport's corner text: the configured lines read from the image on screen and the patient
 * line. Breaks if a prior prints the target's facts, a name prints in DICOM order, an age is lost
 * when only the birth date is known, or a missing part leaves a dangling comma.
 */
import {
  buildCornerTextCustomization,
  formatPatientLine,
} from "@/modules/ohifext/cornerText";
import { OHIFEXT_CONFIG } from "@/modules/ohifext/config";

const WORDS = OHIFEXT_CONFIG.cornerText.words;
const formatDate = (date: string) =>
  `${date.slice(4, 6)}/${date.slice(6, 8)}/${date.slice(0, 4)}`;

describe("formatPatientLine", () => {
  it("prints name, sex, age and birth date in capitals", () => {
    expect(
      formatPatientLine(
        {
          PatientName: [{ Alphabetic: "Doe^John" }],
          PatientSex: "M",
          PatientAge: "055Y",
          PatientBirthDate: "19590526",
        },
        WORDS,
        formatDate,
      ),
    ).toBe("JOHN DOE, MALE, 55Y, 05/26/1959");
  });

  it("computes the age at the study from the birth date when the age is missing", () => {
    expect(
      formatPatientLine(
        { PatientBirthDate: "20000315", StudyDate: "20260314" },
        WORDS,
        formatDate,
      ),
    ).toBe("25Y, 03/15/2000");
  });

  it("leaves missing parts out and gives null when nothing is known", () => {
    expect(formatPatientLine({ PatientSex: "F" }, WORDS, formatDate)).toBe(
      "FEMALE",
    );
    expect(formatPatientLine({}, WORDS, formatDate)).toBeNull();
  });
});

describe("buildCornerTextCustomization", () => {
  const items = buildCornerTextCustomization()["viewportOverlay.topLeft"].$set;

  it("reads each line from the image on screen", () => {
    const accession = items.find(
      (item) => item.id === "AccessionNumberOverlay",
    )!;
    const context = {
      instance: { AccessionNumber: "A-PRIOR" },
      formatters: { formatDate },
    };
    expect(accession.label).toBe("Acc:");
    expect(accession.condition?.(context)).toBe(true);
    expect(accession.contentF(context)).toBe("A-PRIOR");
  });

  it("formats date lines and ends with the patient line", () => {
    const date = items.find((item) => item.id === "StudyDate")!;
    expect(
      date.contentF({
        displaySet: { images: [{ StudyDate: "20260731" }] },
        formatters: { formatDate },
      }),
    ).toBe("07/31/2026");
    expect(items[items.length - 1].id).toBe("PatientOverlay");
  });
});
